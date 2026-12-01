// Finds bounce notices in each sending mailbox's inbox (over IMAP, read-only:
// messages are fetched with BODY.PEEK, so nothing is marked as read or changed).
//   POST with x-cron-token          -> checks every mailbox (scheduled every 15 minutes)
//   POST with a user's session      -> checks that user's mailboxes ("Check now" in Settings)
// Replies asking to unsubscribe, from people this account has emailed, go on the do-not-contact list.
// For each bounce: the sent email is marked Bounced with a readable reason; permanent
// bounces go on the do-not-contact list; a mailbox whose bounce rate passes 5% is paused.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { ImapFlow } from 'npm:imapflow@1.0.164';
import PostalMime from 'npm:postal-mime@2.3.2';
import { PROVIDERS, providerOf } from './providers.ts';
import { isOptOut } from './optOut.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const LOOKBACK_DAYS = 7;
/** Messages read per run; the bookmark stops there and the next run continues. */
const OPT_OUT_BATCH = 50;
const MAX_MESSAGE_BYTES = 256 * 1024;
const PAUSE_MIN_SENT = 20;
const PAUSE_RATE = 0.05;

type Mailbox = { id: string; user_id: string; email: string; provider: string; status: string; last_bounce_uid: number; last_bounce_uidvalidity: number | null; last_optout_uid: number; last_optout_uidvalidity: number | null };

function friendlyReason(code: string | null, diagnostic: string): string {
  const c = code ?? '';
  let base = 'Delivery failed';
  if (/^5\.1\.(0|1|10)$/.test(c) || /does not exist|no such user|user unknown|address not found/i.test(diagnostic)) base = "Address doesn't exist";
  else if (c === '5.2.2' || /mailbox full|over quota/i.test(diagnostic)) base = "Recipient's mailbox is full";
  else if (c === '5.2.1' || /disabled|inactive/i.test(diagnostic)) base = "Recipient's mailbox is disabled";
  else if (/^5\.7\./.test(c) || /spam|blocked|policy|rejected/i.test(diagnostic)) base = "Blocked by the recipient's mail server (spam or policy)";
  else if (/^5\.4\./.test(c) || /domain .*not found|no mx/i.test(diagnostic)) base = "Recipient's domain couldn't be reached";
  else if (/^4\./.test(c)) base = 'Temporary problem; delivery gave up';
  const detail = diagnostic.replace(/\s+/g, ' ').trim().slice(0, 200);
  return detail ? `${base} (${c ? `${c}: ` : ''}${detail})` : base;
}

/** Pulls what we need out of a bounce (RFC 3464 delivery status notification). */
function parseBounce(raw: string) {
  const action = raw.match(/^Action:\s*(\S+)/im)?.[1]?.toLowerCase() ?? 'failed';
  const code = raw.match(/^Status:\s*([245]\.\d{1,3}\.\d{1,3})/im)?.[1] ?? null;
  const diagMatch = raw.match(/^Diagnostic-Code:\s*[^;\r\n]*;?\s*((?:.*)(?:\r?\n[ \t]+.*)*)/im);
  const diagnostic = diagMatch?.[1] ?? '';
  const recipient =
    raw.match(/^Final-Recipient:\s*rfc822;\s*<?([^\s>]+@[^\s>]+)/im)?.[1] ??
    raw.match(/^X-Failed-Recipients:\s*([^\s,]+@[^\s,]+)/im)?.[1] ??
    null;
  const messageIds = [...raw.matchAll(/^(?:Message-ID|References|In-Reply-To):\s*((?:.*)(?:\r?\n[ \t]+.*)*)/gim)]
    .flatMap((m) => [...m[1].matchAll(/<[^>\s]+>/g)].map((x) => x[0]));
  return { action, code, diagnostic, recipient: recipient?.toLowerCase() ?? null, messageIds: [...new Set(messageIds)] };
}

/** Reads new inbox mail and returns who asked to stop, plus the new bookmark. */
async function findOptOuts(client: ImapFlow, box: Mailbox, uidValidity: number, uidNext: number) {
  const fresh = Number(box.last_optout_uidvalidity) !== uidValidity;
  const fromUid = fresh ? 1 : Number(box.last_optout_uid) + 1;
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  const all = ((await client.search({ uid: `${fromUid}:*`, since }, { uid: true })) || []) as number[];
  const uids = all.filter((u) => u >= fromUid).sort((a, b) => a - b);
  const batch = uids.slice(0, OPT_OUT_BATCH);
  const senders = new Set<string>();
  for (const uid of batch) {
    const head = await client.fetchOne(String(uid), { envelope: true }, { uid: true });
    const from = head && head.envelope?.from?.[0]?.address?.trim().toLowerCase();
    if (!from || from === box.email.toLowerCase() || /^(mailer-daemon|postmaster)@/.test(from)) continue;
    // Only people this account has emailed; everyone else's mail is never downloaded.
    if (!(await wasEmailed(box.user_id, from))) continue;
    const msg = await client.fetchOne(String(uid), { source: { maxLength: MAX_MESSAGE_BYTES } }, { uid: true });
    if (!msg || !msg.source) continue;
    try {
      const mail = await new PostalMime().parse(msg.source);
      const headers: Record<string, string> = {};
      for (const h of mail.headers ?? []) headers[h.key.toLowerCase()] = h.value;
      if (isOptOut({ subject: mail.subject ?? '', text: mail.text ?? '', html: mail.html ?? '', headers })) senders.add(from);
    } catch (e) {
      console.error('Unreadable message skipped', uid, String(e)); // one bad message must not stall the bookmark
    }
  }
  const lastUid = uids.length > batch.length ? batch[batch.length - 1] : Math.max(fresh ? 0 : Number(box.last_optout_uid), uidNext - 1);
  return { senders, lastUid };
}

async function wasEmailed(userId: string, address: string): Promise<boolean> {
  // ilike for case; wildcards in the address are escaped so they match literally.
  const { data, error } = await admin
    .from('outbound_emails')
    .select('id')
    .eq('user_id', userId)
    .ilike('to_email', address.replace(/[\\%_]/g, '\\$&'))
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

async function checkMailbox(box: Mailbox) {
  const pw = await admin.rpc('get_mailbox_password', { p_mailbox: box.id });
  if (pw.error || !pw.data) throw new Error('Stored password missing');

  const client = new ImapFlow({
    host: PROVIDERS[providerOf(box.provider)].imap,
    port: 993,
    secure: true,
    auth: { user: box.email, pass: pw.data as string },
    logger: false,
  });
  const found: { bounce: ReturnType<typeof parseBounce>; uid: number }[] = [];
  let newLastUid = box.last_bounce_uid;
  let uidValidity: number | null = null;
  let optOuts: { senders: Set<string>; lastUid: number } | null = null;
  let optOutError: string | null = null;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const mb = client.mailbox as { uidValidity: bigint; uidNext: number };
      uidValidity = Number(mb.uidValidity);
      const fresh = box.last_bounce_uidvalidity !== uidValidity;
      const fromUid = fresh ? 1 : box.last_bounce_uid + 1;
      const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
      const uids = ((await client.search(
        { uid: `${fromUid}:*`, since, or: [{ from: 'mailer-daemon' }, { from: 'postmaster' }] },
        { uid: true }
      )) || []) as number[];
      for (const uid of uids) {
        if (uid < fromUid) continue; // "n:*" always matches the newest message
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (msg && msg.source) found.push({ bounce: parseBounce(new TextDecoder().decode(msg.source)), uid });
      }
      // Kept apart from bounces: a problem reading replies never stops bounce handling.
      try {
        optOuts = await findOptOuts(client, box, uidValidity, mb.uidNext ?? 1);
      } catch (e) {
        console.error('Opt-out check failed', box.id, e);
        optOutError = `Couldn't check for unsubscribe replies: ${String((e as Error).message ?? e).slice(0, 120)}`;
      }
      newLastUid = Math.max(fresh ? 0 : box.last_bounce_uid, (mb.uidNext ?? 1) - 1);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }

  let optedOut = 0;
  if (optOuts) {
    let failed = false;
    for (const email of optOuts.senders) {
      const { data, error } = await admin
        .from('suppressions')
        .upsert({ user_id: box.user_id, email, reason: 'replied unsubscribe' }, { onConflict: 'user_id,email', ignoreDuplicates: true })
        .select('email');
      if (error) {
        failed = true;
        optOutError = "Couldn't save an unsubscribe request; it will be retried.";
        console.error('Opt-out not saved', error);
      } else optedOut += data?.length ?? 0;
    }
    // Move the bookmark only once every request is saved, so none is lost.
    if (!failed) {
      const { error } = await admin
        .from('sending_mailboxes')
        .update({ last_optout_uid: optOuts.lastUid, last_optout_uidvalidity: uidValidity })
        .eq('id', box.id);
      if (error) console.error('Opt-out bookmark not saved', error);
    }
  }

  let bounced = 0;
  for (const { bounce } of found) {
    if (bounce.action === 'delayed' || bounce.action === 'delivered' || bounce.action === 'relayed') continue;
    // Match by the original Message-ID, else the latest email this mailbox sent to that address.
    let row: { id: string; to_email: string } | null = null;
    if (bounce.messageIds.length > 0) {
      const r = await admin
        .from('outbound_emails')
        .select('id, to_email')
        .eq('mailbox_id', box.id)
        .in('message_id', bounce.messageIds)
        .limit(1)
        .maybeSingle();
      row = r.data;
    }
    if (!row && bounce.recipient) {
      const r = await admin
        .from('outbound_emails')
        .select('id, to_email')
        .eq('mailbox_id', box.id)
        .eq('status', 'Sent')
        .ilike('to_email', bounce.recipient)
        .order('sent_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      row = r.data;
    }
    if (!row) continue;
    const hard = !bounce.code || bounce.code.startsWith('5.');
    await admin
      .from('outbound_emails')
      .update({
        status: 'Bounced',
        bounce_type: hard ? 'hard' : 'soft',
        bounce_reason: friendlyReason(bounce.code, bounce.diagnostic),
        bounced_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .neq('status', 'Bounced');
    if (hard) {
      await admin
        .from('suppressions')
        .upsert({ user_id: box.user_id, email: row.to_email.toLowerCase(), reason: 'bounced' }, { onConflict: 'user_id,email', ignoreDuplicates: true });
    }
    bounced++;
  }

  await admin
    .from('sending_mailboxes')
    .update({
      last_bounce_uid: newLastUid,
      last_bounce_uidvalidity: uidValidity,
      last_bounce_check_at: new Date().toISOString(),
      last_bounce_check_error: optOutError,
    })
    .eq('id', box.id);

  // Protect the domain: pause a mailbox whose recent bounce rate is too high.
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data: recent } = await admin
    .from('outbound_emails')
    .select('status, bounce_type')
    .eq('mailbox_id', box.id)
    .in('status', ['Sent', 'Bounced'])
    .gte('sent_at', since);
  const total = recent?.length ?? 0;
  const hardBounces = (recent ?? []).filter((r) => r.status === 'Bounced' && r.bounce_type === 'hard').length;
  if (box.status === 'active' && total >= PAUSE_MIN_SENT && hardBounces / total >= PAUSE_RATE) {
    const pct = Math.round((hardBounces / total) * 100);
    await admin
      .from('sending_mailboxes')
      .update({
        status: 'paused',
        last_error: `Paused automatically: ${pct}% of emails bounced in the last ${LOOKBACK_DAYS} days. Remove bad addresses, then resume.`,
      })
      .eq('id', box.id);
  }
  return { mailbox: box.email, bounceNotices: found.length, bounced, optedOut };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    let query = admin
      .from('sending_mailboxes')
      .select('id, user_id, email, provider, status, last_bounce_uid, last_bounce_uidvalidity, last_optout_uid, last_optout_uidvalidity')
      .in('status', ['active', 'paused']);

    const cronToken = req.headers.get('x-cron-token');
    if (cronToken) {
      const { data: cfg } = await admin.from('push_config').select('cron_token').eq('id', 1).maybeSingle();
      if (!cfg || cfg.cron_token !== cronToken) return json({ error: 'Forbidden' }, 403);
    } else {
      const token = req.headers.get('Authorization')?.replace('Bearer ', '');
      const { data: auth, error } = await admin.auth.getUser(token);
      if (error || !auth.user) return json({ error: 'Sign in first.' }, 401);
      query = query.eq('user_id', auth.user.id);
    }

    const { data: boxes, error } = await query;
    if (error) throw error;
    const results = [];
    for (const box of (boxes ?? []) as Mailbox[]) {
      try {
        results.push(await checkMailbox(box));
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        const friendly = /auth|credentials|login|535/i.test(msg)
          ? "Couldn't sign in to read the inbox. Check its password in Settings."
          : /IMAP|disabled|not enabled/i.test(msg)
          ? "Couldn't read the inbox. Make sure IMAP access is turned on for it."
          : `Couldn't read the inbox: ${msg.slice(0, 160)}`;
        await admin
          .from('sending_mailboxes')
          .update({ last_bounce_check_at: new Date().toISOString(), last_bounce_check_error: friendly })
          .eq('id', box.id);
        results.push({ mailbox: box.email, error: friendly });
      }
    }
    return json({ checked: results.length, results });
  } catch (e) {
    console.error(e);
    return json({ error: 'Bounce check failed.' }, 500);
  }
});
