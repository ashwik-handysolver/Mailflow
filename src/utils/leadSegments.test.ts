import assert from 'node:assert/strict';
import test from 'node:test';
import { Lead } from '../types/outreach';
import { inSegment, linkedinHref, variableKey } from './leadSegments';
import { personalizeEmail } from './personalization';

const now = 100 * 86_400_000;
const lead = (status: Lead['status'], daysAgo: number | null) =>
  ({ status, lastContacted: daysAgo === null ? null : new Date(now - daysAgo * 86_400_000).toISOString() }) as Lead;

test('unresponsive needs a contacted lead with a week of silence', () => {
  assert.equal(inSegment(lead('Contacted', 8), 'unresponsive', now), true);
  assert.equal(inSegment(lead('Contacted', 2), 'unresponsive', now), false);
  assert.equal(inSegment(lead('Replied', 30), 'unresponsive', now), false);
  assert.equal(inSegment(lead('New', null), 'unresponsive', now), false);
});

test('variableKey makes typeable names', () => {
  assert.equal(variableKey(' Company Size '), 'company_size');
  assert.equal(variableKey('!!'), '');
});

test('linkedinHref accepts only linkedin.com', () => {
  assert.equal(linkedinHref('linkedin.com/in/ava'), 'https://linkedin.com/in/ava');
  assert.equal(linkedinHref('https://www.linkedin.com/in/ava?x=1'), 'https://www.linkedin.com/in/ava');
  assert.equal(linkedinHref('javascript:alert(1)'), null);
  assert.equal(linkedinHref('https://evil-linkedin.com/in/a'), null);
});

test('custom variables are filled, escaped, and flagged when missing', () => {
  const r = personalizeEmail({ subject: 'In {{city}}', bodyHtml: '<p>{{ City }}</p>', lead: { customFields: { city: 'A<b>' } } });
  assert.equal(r.subject, 'In A<b>');
  assert.equal(r.bodyHtml, '<p>A&lt;b&gt;</p>');
  const m = personalizeEmail({ subject: 'Hi {{city}}!', bodyHtml: '', lead: {} });
  assert.equal(m.subject, 'Hi !');
  assert.deepEqual(m.missingCustom, ['city']);
  assert.equal(m.hasMissingFields, true);
});

test('a lead value containing braces is not treated as a variable', () => {
  const r = personalizeEmail({ subject: '{{company}}', bodyHtml: '', lead: { company: '{{city}}', customFields: { city: 'X' } } });
  assert.equal(r.subject, '{{city}}');
});
