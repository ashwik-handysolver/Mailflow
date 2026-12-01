// Manages sending mailboxes. Every action verifies the caller's Supabase session.
//   { action: 'add', email, displayName, password, dailyLimit, replyTo?, provider? }
//   { action: 'test', id }
//   { action: 'set-password', id, password }
// The app password is checked against the provider's SMTP server, then stored in Vault.
// It is never returned to the browser.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import nodemailer from 'npm:nodemailer@6.9.16';
import { cleanPassword, isAuthError, minPasswordError, PROVIDERS, ProviderId, providerOf, rejectedLogin } from './providers.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const SMTP_PORT = 465;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Logs in to the SMTP server without sending anything. Returns a readable error or null. */
async function verifyLogin(provider: ProviderId, email: string, password: string): Promise<string | null> {
  const transport = nodemailer.createTransport({
    host: PROVIDERS[provider].smtp,
    port: SMTP_PORT,
    secure: true,
    auth: { user: email, pass: password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
  try {
    await transport.verify();
    return null;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (isAuthError(msg)) return rejectedLogin(provider);
    if (/timeout|ETIMEDOUT|ECONNREFUSED/i.test(msg)) return `Couldn't reach ${PROVIDERS[provider].name}'s mail server. Try again in a moment.`;
    return `Login failed: ${msg}`;
  } finally {
    transport.close();
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const token = req.headers.get('Authorization')?.replace('Bearer ', '');
    const { data: auth, error: authError } = await admin.auth.getUser(token);
    if (authError || !auth.user) return json({ error: 'Sign in first.' }, 401);
    const userId = auth.user.id;
    const body = await req.json().catch(() => ({}));

    if (body.action === 'add') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const provider = providerOf(body.provider);
      const password = cleanPassword(provider, body.password);
      const displayName = String(body.displayName ?? '').trim().slice(0, 120);
      const replyTo = body.replyTo ? String(body.replyTo).trim().toLowerCase() : null;
      const dailyLimit = Math.min(2000, Math.max(1, Number(body.dailyLimit) || 50));
      if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
      if (replyTo && !EMAIL_RE.test(replyTo)) return json({ error: 'Enter a valid reply-to address.' }, 400);
      if (password.trim().length < 8) return json({ error: minPasswordError(provider) }, 400);

      const existing = await admin.from('sending_mailboxes').select('id').eq('user_id', userId).eq('email', email).maybeSingle();
      if (existing.data) return json({ error: 'This mailbox is already connected.' }, 409);

      const loginError = await verifyLogin(provider, email, password);
      if (loginError) return json({ error: loginError }, 400);

      const secret = await admin.rpc('create_mailbox_secret', { p_password: password, p_name: `mailbox:${userId}:${email}:${crypto.randomUUID()}` });
      if (secret.error) throw secret.error;
      const ins = await admin
        .from('sending_mailboxes')
        .insert({
          user_id: userId,
          email,
          provider,
          display_name: displayName,
          reply_to: replyTo,
          daily_limit: dailyLimit,
          secret_id: secret.data,
          last_tested_at: new Date().toISOString(),
        })
        .select('id, email, provider, display_name, reply_to, daily_limit, status, last_error, last_tested_at, created_at')
        .single();
      if (ins.error) throw ins.error;
      return json({ mailbox: ins.data });
    }

    if (body.action === 'test' || body.action === 'set-password') {
      const { data: mailbox } = await admin
        .from('sending_mailboxes')
        .select('id, email, user_id, provider')
        .eq('id', String(body.id ?? ''))
        .maybeSingle();
      if (!mailbox || mailbox.user_id !== userId) return json({ error: 'Mailbox not found.' }, 404);

      const provider = providerOf(mailbox.provider);
      let password: string;
      if (body.action === 'set-password') {
        password = cleanPassword(provider, body.password);
        if (password.trim().length < 8) return json({ error: minPasswordError(provider) }, 400);
      } else {
        const pw = await admin.rpc('get_mailbox_password', { p_mailbox: mailbox.id });
        if (pw.error || !pw.data) throw pw.error ?? new Error('Stored password missing.');
        password = pw.data as string;
      }

      const loginError = await verifyLogin(provider, mailbox.email, password);
      if (!loginError && body.action === 'set-password') {
        const upd = await admin.rpc('update_mailbox_password', { p_mailbox: mailbox.id, p_password: password });
        if (upd.error) throw upd.error;
      }
      const patch = loginError
        ? { status: 'error', last_error: loginError, last_tested_at: new Date().toISOString() }
        : { status: 'active', last_error: null, last_tested_at: new Date().toISOString() };
      if (!(loginError && body.action === 'set-password')) {
        await admin.from('sending_mailboxes').update(patch).eq('id', mailbox.id);
      }
      return loginError ? json({ ok: false, error: loginError }) : json({ ok: true });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Something went wrong on the server.' }, 500);
  }
});
