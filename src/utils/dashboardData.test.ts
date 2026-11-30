import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivityEntry, groupRepeats, LeadEngagement, mergeStream } from './dashboardData';

const open = (id: string, at: number, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id, at, kind: 'opens', title: 'Ashwik opened "Intro"', leadId: 'a', campaignId: 'c1', ...extra,
});
const lead = (id: string, extra: Partial<LeadEngagement> = {}): LeadEngagement =>
  ({ lead: { id, lastContacted: null }, tier: 1, opens: 0, filters: new Set(), ...extra }) as unknown as LeadEngagement;

test('groupRepeats folds identical consecutive events and keeps the latest time', () => {
  const out = groupRepeats([open('1', 30), open('2', 20), open('3', 10)]);
  assert.equal(out.length, 1);
  assert.equal(out[0].count, 3);
  assert.equal(out[0].at, 30);
});

test('groupRepeats keeps different campaigns and non-consecutive events apart', () => {
  assert.equal(groupRepeats([open('1', 30), open('2', 20, { campaignId: 'c2' }), open('3', 10)]).length, 3);
});

test('mergeStream is newest first and drops opens the lead row already shows', () => {
  const out = mergeStream(
    [lead('a', { opens: 2, lastOpenedAt: 15 }), lead('b', { tier: 2, lastSentAt: 40 })],
    [open('1', 15), { id: 'c', at: 20, kind: 'campaign', title: 'Intro sent to 6', campaignId: 'c1' }]
  );
  assert.deepEqual(out.map((i) => (i.type === 'lead' ? i.lead.lead.id : i.event.id)), ['b', 'c', 'a']);
});

test('mergeStream keeps opens by people who are not ranked leads', () => {
  assert.equal(mergeStream([], [open('1', 15)]).length, 1);
});

test('mergeStream shows a bounce once, as the event with the reason', () => {
  const out = mergeStream(
    [lead('a', { tier: 5, bounced: true, lastSentAt: 5 })],
    [{ id: 'b1', at: 6, kind: 'bounce', title: 'Email to A bounced', detail: '550', leadId: 'a' }]
  );
  assert.deepEqual(out.map((i) => i.type), ['event']);
});
