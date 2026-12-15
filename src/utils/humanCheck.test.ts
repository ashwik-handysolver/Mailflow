import assert from 'node:assert/strict';
import test from 'node:test';
import { checkHuman } from './humanCheck';

const has = (notes: { text: string }[], part: RegExp) => notes.some((n) => part.test(n.text));

test('a short, specific note with a question passes cleanly', () => {
  const n = checkHuman('Quick question about {{company}}', '<p>Hi {{name}},</p><p>Saw your team is hiring in Pune. Are you still handling outreach by hand?</p>');
  assert.deepEqual(n, []);
});

test('flags ad-like subjects', () => {
  assert.ok(has(checkHuman('FREE demo for you!', '<p>ok?</p>'), /"!"/));
  assert.ok(has(checkHuman('FREE demo', '<p>ok?</p>'), /capital/));
  assert.ok(has(checkHuman('Limited time offer', '<p>ok?</p>'), /spam-filter/));
  assert.ok(has(checkHuman('Re: our chat', '<p>ok?</p>'), /Re:/));
});

test('variables never trigger notes on their own', () => {
  assert.deepEqual(checkHuman('{{name}}, a thought', '<p>Hi {{name}}, is {{company}} hiring?</p>'), []);
});

test('flags links, images, attachments and length', () => {
  const body = '<p><a href="https://a.com">a</a> <a href="https://b.com">b</a><img src="x"></p>' + '<p>word </p>'.repeat(160);
  const n = checkHuman('Hello', body, { attachments: 1 });
  for (const r of [/one link/, /images/, /attachments/, /words/]) assert.ok(has(n, r), String(r));
});

test('your current templates get specific advice', () => {
  const n = checkHuman(
    "Let's explore an opportunity with {{company}}",
    "<p>Hi {{name}},</p><p>I hope you're doing well. I wanted to reach out to explore how our team could work with {{company}}.</p><p>Would you be open to a short call this week?</p>"
  );
  assert.ok(has(n, /sounds like a template/));
  assert.ok(!has(n, /question/));
});

test('brochure-style pitches are caught', () => {
  const n = checkHuman('Helping teams', '<p>We streamline outreach.</p><ul><li>a</li><li>b</li><li>c</li></ul>');
  assert.ok(has(n, /Bullet/));
  assert.ok(has(n, /"streamline"/));
  assert.ok(has(n, /question/));
});
