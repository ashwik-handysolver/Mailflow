// Sends one personalized email through one of the caller's connected mailboxes (Google or Hostinger).
// POST { campaignId, leadId, to, toName, subject, html, trackOpens?, attachments?: [{ path, name, type }] }
// -> { status: 'Sent' | 'Failed', error?, mailbox? }
//
// Rules applied here, so the browser can't skip them:
// - suppressed (unsubscribed/bounced) addresses are never emailed
// - each mailbox stops at its daily limit (UTC day)
// - a lead keeps getting email from the mailbox that first wrote to them
// - every email ends with a plain "reply unsubscribe" line (no links in the body, which
//   helps inbox placement) and carries List-Unsubscribe headers so Gmail can show its
//   own Unsubscribe button: mailto (reply) plus one-click https.
// - with trackOpens, a 1x1 tracking image is added (open tracking is off unless the user turns it on)
// Styled emails (full HTML documents) mark where the opt-out line goes with
// <!--MAILFLOW_OPT_OUT-->; plain emails get it appended.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import nodemailer from 'npm:nodemailer@6.9.16';
import { isAuthError, isLimitError, PROVIDERS, providerOf } from './providers.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const SMTP_PORT = 465;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const UNSUBSCRIBE_URL = `${SUPABASE_URL}/functions/v1/unsubscribe`;
const TRACK_OPEN_URL = `${SUPABASE_URL}/functions/v1/track-open`;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const OPT_OUT_PLACEHOLDER = '<!--MAILFLOW_OPT_OUT-->';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OPT_OUT_LINE = 'If you\'d rather not hear from me, just reply "unsubscribe" and I won\'t email you again.';

function htmlToText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<img[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function startOfUtcDay(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

type Mailbox = { id: string; email: string; display_name: string; reply_to: string | null; daily_limit: number; provider: string };

async function pickMailbox(userId: string, leadId: string | null): Promise<{ mailbox: Mailbox | null; reason?: string }> {
  const { data: boxes, error } = await admin
    .from('sending_mailboxes')
    .select('id, email, display_name, reply_to, daily_limit, provider')
    .eq('user_id', userId)
    .eq('status', 'active');
  if (error) throw error;
  if (!boxes || boxes.length === 0) return { mailbox: null, reason: 'No active sending mailbox. Add or resume one in Settings.' };

  const { data: today, error: e2 } = await admin
    .from('outbound_emails')
    .select('mailbox_id')
    .in('mailbox_id', boxes.map((b) => b.id))
    .in('status', ['Sent', 'Pending', 'Bounced'])
    .gte('sent_at', startOfUtcDay());
  if (e2) throw e2;
  const used = new Map<string, number>();
  for (const r of today ?? []) used.set(r.mailbox_id, (used.get(r.mailbox_id) ?? 0) + 1);
  const hasRoom = (b: Mailbox) => (used.get(b.id) ?? 0) < b.daily_limit;

  // Keep the conversation in one inbox: reuse the mailbox that last emailed this lead.
  if (leadId) {
    const { data: prev } = await admin
      .from('outbound_emails')
      .select('mailbox_id')
      .eq('user_id', userId)
      .eq('lead_id', leadId)
      .eq('status', 'Sent')
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const same = prev && boxes.find((b) => b.id === prev.mailbox_id);
    if (same) {
      return hasRoom(same)
        ? { mailbox: same }
        : { mailbox: null, reason: `Daily limit reached for ${same.email}, which this lead was emailed from. Try again tomorrow.` };
    }
  }

  // Otherwise the mailbox with the most room left (spreads sends evenly).
  const open = boxes.filter(hasRoom).sort((a, b) => (used.get(a.id) ?? 0) / a.daily_limit - (used.get(b.id) ?? 0) / b.daily_limit);
  if (open.length === 0) return { mailbox: null, reason: 'Daily sending limit reached on all mailboxes. Try again tomorrow or raise a limit in Settings.' };
  return { mailbox: open[0] };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const token = req.headers.get('Authorization')?.replace('Bearer ', '');
    const { data: auth, error: authError } = await admin.auth.getUser(token);
    if (authError || !auth.user) return json({ error: 'Sign in first.' }, 401);
    const userId = auth.user.id;

    const body = await req.json().catch(() => ({}));
    const to = String(body.to ?? '').trim();
    const toLower = to.toLowerCase();
    const subject = String(body.subject ?? '').slice(0, 998);
    const html = String(body.html ?? '');
    const leadId = body.leadId ? String(body.leadId) : null;
    const campaignId = body.campaignId ? String(body.campaignId) : null;
    const trackOpens = body.trackOpens === true;
    if (!EMAIL_RE.test(to)) return json({ status: 'Failed', error: 'Invalid recipient email address' });
    if (!subject.trim()) return json({ status: 'Failed', error: 'Missing subject' });

    const { data: suppressed } = await admin.from('suppressions').select('reason').eq('user_id', userId).eq('email', toLower).maybeSingle();
    if (suppressed) return json({ status: 'Failed', error: `Not sent: address is on your do-not-contact list (${suppressed.reason})` });

    const { mailbox, reason } = await pickMailbox(userId, leadId);
    if (!mailbox) return json({ status: 'Failed', error: reason });

    // Reserve the send first so concurrent requests count against the cap, and to get the unsubscribe token.
    const { data: row, error: insError } = await admin
      .from('outbound_emails')
      .insert({
        user_id: userId,
        mailbox_id: mailbox.id,
        campaign_id: campaignId,
        lead_id: leadId,
        to_email: to,
        status: 'Pending',
        open_tracked: trackOpens,
      })
      .select('id')
      .single();
    if (insError) throw insError;

    const finish = (patch: Record<string, unknown>) => admin.from('outbound_emails').update(patch).eq('id', row.id);

    // Attachments: only files inside the caller's own Storage folder.
    const attachments: { filename: string; content: Uint8Array; contentType?: string }[] = [];
    let totalBytes = 0;
    for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
      const path = String(a.path ?? '');
      if (!path.startsWith(`${userId}/`)) {
        await finish({ status: 'Failed', error: 'Attachment not allowed' });
        return json({ status: 'Failed', error: 'Attachment not allowed' });
      }
      const { data: blob, error: dlError } = await admin.storage.from('attachments').download(path);
      if (dlError || !blob) {
        await finish({ status: 'Failed', error: 'Attachment missing' });
        return json({ status: 'Failed', error: `Attachment "${a.name}" could not be loaded` });
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      totalBytes += bytes.byteLength;
      attachments.push({ filename: String(a.name ?? 'attachment'), content: bytes, contentType: a.type || undefined });
    }
    if (totalBytes > MAX_ATTACHMENT_BYTES) {
      await finish({ status: 'Failed', error: 'Attachments too large' });
      return json({ status: 'Failed', error: 'Attachments exceed 20 MB' });
    }

    const pw = await admin.rpc('get_mailbox_password', { p_mailbox: mailbox.id });
    if (pw.error || !pw.data) throw pw.error ?? new Error('Mailbox password missing');

    // Opt-outs reach the mailbox's inbox (or its reply-to); the one-click header goes to our endpoint.
    const optOutAddress = mailbox.reply_to ?? mailbox.email;
    const oneClickLink = `${UNSUBSCRIBE_URL}?t=${row.id}`;
    let fullHtml = html.includes(OPT_OUT_PLACEHOLDER)
      ? html.replace(OPT_OUT_PLACEHOLDER, OPT_OUT_LINE)
      : `${html}<p style="margin-top:24px;font-size:12px;color:#8a8a8a">${OPT_OUT_LINE}</p>`;
    if (trackOpens) {
      const pixel = `<img src="${TRACK_OPEN_URL}?t=${row.id}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;">`;
      fullHtml = /<\/body>/i.test(fullHtml) ? fullHtml.replace(/<\/body>/i, `${pixel}</body>`) : `${fullHtml}${pixel}`;
    }
    const textBody = htmlToText(html.replace(OPT_OUT_PLACEHOLDER, ''));

    const provider = providerOf(mailbox.provider);
    const { name: providerName, smtp } = PROVIDERS[provider];
    const transport = nodemailer.createTransport({
      host: smtp,
      port: SMTP_PORT,
      secure: true,
      auth: { user: mailbox.email, pass: pw.data as string },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 60_000,
    });
    try {
      const info = await transport.sendMail({
        from: mailbox.display_name ? { name: mailbox.display_name, address: mailbox.email } : mailbox.email,
        to: body.toName ? { name: String(body.toName), address: to } : to,
        replyTo: mailbox.reply_to ?? undefined,
        subject,
        html: fullHtml,
        text: `${textBody}\n\n${OPT_OUT_LINE}`,
        attachments,
        headers: {
          'List-Unsubscribe': `<mailto:${optOutAddress}?subject=unsubscribe>, <${oneClickLink}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      await finish({ status: 'Sent', message_id: info.messageId ?? null, sent_at: new Date().toISOString() });
      return json({ status: 'Sent', mailbox: mailbox.email });
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      const authProblem = isAuthError(msg);
      const limitProblem = isLimitError(provider, msg);
      const error = authProblem
        ? `${providerName} rejected the login for ${mailbox.email}. Update its password in Settings.`
        : limitProblem
        ? `${providerName}'s sending limit was reached for ${mailbox.email}.`
        : msg.slice(0, 300);
      await finish({ status: 'Failed', error });
      if (authProblem) await admin.from('sending_mailboxes').update({ status: 'error', last_error: error }).eq('id', mailbox.id);
      if (limitProblem) await admin.from('sending_mailboxes').update({ status: 'paused', last_error: error }).eq('id', mailbox.id);
      return json({ status: 'Failed', error, mailbox: mailbox.email });
    } finally {
      transport.close();
    }
  } catch (e) {
    console.error(e);
    return json({ status: 'Failed', error: 'The sending service hit an unexpected error.' }, 500);
  }
});
