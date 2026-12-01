// Mail providers MailFlow can send through. Each function folder has an identical copy
// (functions are bundled separately); src/utils/providers.test.ts checks they match.

export const PROVIDERS = {
  google: { name: 'Google', smtp: 'smtp.gmail.com', imap: 'imap.gmail.com' },
  hostinger: { name: 'Hostinger', smtp: 'smtp.hostinger.com', imap: 'imap.hostinger.com' },
} as const;
export type ProviderId = keyof typeof PROVIDERS;

/** Anything unknown is Google, which every mailbox was before providers existed. */
export const providerOf = (value: unknown): ProviderId => (value === 'hostinger' ? 'hostinger' : 'google');

/** Google shows app passwords in groups with spaces that aren't part of them. Elsewhere, spaces count. */
export const cleanPassword = (p: ProviderId, raw: unknown): string =>
  p === 'google' ? String(raw ?? '').replace(/\s+/g, '') : String(raw ?? '');

export const minPasswordError = (p: ProviderId): string =>
  p === 'google' ? 'Enter the 16-character app password.' : "Enter the mailbox's password.";

export function isAuthError(message: string): boolean {
  return /\b535\b|Username and Password not accepted|Invalid login|BadCredentials|authentication failed/i.test(message);
}

/** The account's own sending limit, as opposed to one recipient refusing the email. */
export function isLimitError(p: ProviderId, message: string): boolean {
  return p === 'google'
    ? /550[- ]5\.4\.5|Daily user sending limit|sending limit exceeded/i.test(message)
    : /hostinger_out_ratelimit|\bratelimit\b|rate limit|sending limit|outgoing.{0,20}(limit|quota)|quota exceeded for sending/i.test(message);
}

export const rejectedLogin = (p: ProviderId): string =>
  p === 'google'
    ? 'Google rejected the login. Check the address and use an app password (not the account password).'
    : "Hostinger rejected the login. Check the address and use the mailbox's own password (not your hPanel password).";
