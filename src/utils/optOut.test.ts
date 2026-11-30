import assert from 'node:assert/strict';
import test from 'node:test';
import { isOptOut, newText } from '../../supabase/functions/check-bounces/optOut';

const FOOTER = 'If you\'d rather not hear from me, just reply "unsubscribe" and I won\'t email you again.';
const QUOTE = `\n\nOn Mon, Nov 30, 2026 at 3:51 PM Ashwik <a@example.com> wrote:\n> Hi there\n> ${FOOTER}`;
const mail = (text: string, o: { subject?: string; html?: string; headers?: Record<string, string> } = {}) => ({
  subject: o.subject ?? 'Re: Hello',
  text,
  html: o.html ?? '',
  headers: o.headers ?? {},
});

for (const t of [
  'unsubscribe', 'Unsubscribe.', '"unsubscribe"', 'UNSUBSCRIBE please', 'Please unsubscribe me, thanks', 'stop', 'Please stop emailing me',
  'Hi, kindly remove me from your list.', 'Don’t contact me again', 'Not interested.\nUnsubscribe\n\nJane Doe\nCEO, Acme',
])
  test(`opts out: ${JSON.stringify(t)}`, () => assert.equal(isOptOut(mail(t + QUOTE)), true));

for (const t of [
  'Sounds good, can we talk Tuesday?', "Please don't unsubscribe me, I want these", 'What is your unsubscribe rate like?',
  'Let us not stop here, happy to chat!', 'Yes please, send the deck', '',
])
  test(`keeps: ${JSON.stringify(t)}`, () => assert.equal(isOptOut(mail(t + QUOTE)), false));

test('the quoted footer alone never counts, quoted or not', () => {
  assert.equal(isOptOut(mail(`Thanks!\n\n${FOOTER}`)), false);
  assert.equal(isOptOut(mail('', { html: `<p>Great, thanks</p><div class="gmail_quote"><p>${FOOTER}</p></div>` })), false);
  assert.equal(isOptOut(mail(`Interested!\n\nFrom: Ashwik <a@example.com>\nSent: Monday\n${FOOTER}`)), false);
});

test('a wrapped "On ... wrote:" line still ends the new text', () => {
  assert.equal(newText(mail('Hi\n\nOn Mon, Nov 30, 2026 at 3:51 PM Ashwik\n<a@example.com> wrote:\n\nunsubscribe')), 'Hi');
});

test('html-only opt out', () => assert.equal(isOptOut(mail('', { html: '<div>Unsubscribe</div><blockquote>old</blockquote>' })), true));
test('mailto unsubscribe subject', () => assert.equal(isOptOut(mail('', { subject: 'unsubscribe' })), true));
test('a reply to a subject about unsubscribing is not a request', () => assert.equal(isOptOut(mail('Good point', { subject: 'Re: unsubscribe' })), false));
test('auto-replies are ignored', () => {
  assert.equal(isOptOut(mail('unsubscribe', { headers: { 'auto-submitted': 'auto-replied' } })), false);
  assert.equal(isOptOut(mail('unsubscribe', { headers: { precedence: 'bulk' } })), false);
});
test('long conversations that mention it are left to a person', () => {
  assert.equal(isOptOut(mail('word '.repeat(45) + 'how do people unsubscribe from this')), false);
});
