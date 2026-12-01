import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cleanPassword, isAuthError, isLimitError, PROVIDERS, providerOf } from '../../supabase/functions/mailboxes/providers';

const read = (fn: string) => readFileSync(`supabase/functions/${fn}/providers.ts`, 'utf8').replace(/\r\n/g, '\n');

test('every function has the same provider rules', () => {
  assert.equal(read('send-email'), read('mailboxes'));
  assert.equal(read('check-bounces'), read('mailboxes'));
});

test('missing or unknown providers stay on Google', () => {
  for (const v of [undefined, null, '', 'google', 'evil.example.com']) assert.equal(providerOf(v), 'google');
  assert.equal(providerOf('hostinger'), 'hostinger');
  assert.equal(PROVIDERS.google.smtp, 'smtp.gmail.com');
});

test('spaces are removed only from Google app passwords', () => {
  assert.equal(cleanPassword('google', 'abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.equal(cleanPassword('hostinger', ' My pass word1 '), ' My pass word1 ');
});

test('login and limit errors are recognised', () => {
  assert.ok(isAuthError('Invalid login: 535 5.7.8 Error: authentication failed'));
  assert.ok(isAuthError('535-5.7.8 Username and Password not accepted'));
  assert.ok(isLimitError('google', '550 5.4.5 Daily user sending limit exceeded'));
  assert.ok(isLimitError('hostinger', '451 4.7.1 Ratelimit "hostinger_out_ratelimit" exceeded'));
});

test("a recipient's refusal never pauses the mailbox", () => {
  for (const m of ['550 5.1.1 User unknown', '552 5.2.2 Mailbox full', '554 5.7.1 Message rejected as spam'])
    for (const p of ['google', 'hostinger'] as const) assert.equal(isLimitError(p, m) || isAuthError(m), false, m);
});
