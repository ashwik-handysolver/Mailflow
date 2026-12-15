import { stripHtml } from './personalization';

/** One thing that makes an email read like marketing or a template instead of a person. */
export interface HumanNote {
  /** "fix": spam filters and readers react badly. "tip": would read more naturally. */
  level: 'fix' | 'tip';
  text: string;
}

const SPAMMY = /\b(free|guarantee[ds]?|risk[- ]free|act now|limited time|urgent|exclusive (deal|offer)|special (offer|promotion)|discount|best price|lowest price|no obligation|winner|congratulations|cash|earn money|100% free|click here|buy now|order now|don'?t miss)\b/i;
const CLICHE = /\b(i hope (this|my) (e-?mail|message) finds you well|i hope you('| a)re (doing )?(well|good)|i wanted to reach out|i am reaching out|just checking in|circling back|touching base|per my last (e-?mail|message))\b/i;
const BUZZ = /\b(synerg\w*|leverage|streamline|cutting[- ]edge|world[- ]class|best[- ]in[- ]class|revolutionary|game[- ]changer|innovative solution|seamless(ly)?|unlock|supercharge|10x)\b/gi;
const EMOJI = /\p{Extended_Pictographic}/u;

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const shouting = (s: string) => words(s).filter((w) => /^[A-Z]{4,}[!?.,]*$/.test(w)).length;

/** Plain-language notes for one draft. Variables like {{name}} are ignored. */
export function checkHuman(subject: string, bodyHtml: string, opts: { attachments?: number } = {}): HumanNote[] {
  const notes: HumanNote[] = [];
  const subj = subject.replace(/\{\{[^}]+\}\}/g, 'X').trim();
  const text = stripHtml(bodyHtml).replace(/\{\{[^}]+\}\}/g, 'X');
  const links = (bodyHtml.match(/<a\s[^>]*href=/gi) ?? []).length + (text.match(/https?:\/\/\S+/g) ?? []).length;
  const images = (bodyHtml.match(/<img\b/gi) ?? []).length;
  const wordCount = words(text).length;

  // Subject
  if (subj.length > 60) notes.push({ level: 'tip', text: 'Shorten the subject. People write short ones, about 3 to 7 words.' });
  if (/!/.test(subj)) notes.push({ level: 'fix', text: 'Remove the "!" from the subject. It reads like an ad.' });
  if (shouting(subj) > 0) notes.push({ level: 'fix', text: 'Avoid capital-letter words in the subject.' });
  if (SPAMMY.test(subj)) notes.push({ level: 'fix', text: `"${subj.match(SPAMMY)![0]}" in the subject is a common spam-filter trigger.` });
  if (EMOJI.test(subj)) notes.push({ level: 'tip', text: 'Drop the emoji from the subject for a first email.' });
  if (/^\s*(re|fwd?)\s*:/i.test(subj)) notes.push({ level: 'fix', text: 'Don\'t start with "Re:" or "Fwd:" when it isn\'t a reply. It misleads people and filters notice.' });
  if (subj && subj.split(/\s+/).length >= 4 && subj.split(/\s+/).every((w) => /^[A-Z0-9X{]/.test(w)))
    notes.push({ level: 'tip', text: 'Write the subject like a sentence, not In Title Case, so it looks personal.' });

  // Body
  if (SPAMMY.test(text)) notes.push({ level: 'fix', text: `"${text.match(SPAMMY)![0]}" in the message is a common spam-filter trigger.` });
  if (shouting(text) > 0) notes.push({ level: 'fix', text: 'Avoid words in capital letters.' });
  if ((text.match(/!/g) ?? []).length > 1) notes.push({ level: 'tip', text: 'Use at most one "!" in the message.' });
  if (links > 1) notes.push({ level: 'fix', text: `Keep it to one link at most (this has ${links}). None is best in a first email.` });
  else if (links === 1) notes.push({ level: 'tip', text: 'A first email without links lands in the inbox more often.' });
  if (images > 0) notes.push({ level: 'fix', text: 'Remove images. Plain text reads like a real person wrote it.' });
  if ((opts.attachments ?? 0) > 0) notes.push({ level: 'fix', text: 'Leave out attachments in a first email; offer to send them if the person replies.' });
  if (wordCount > 150) notes.push({ level: 'tip', text: `Cut it down: ${wordCount} words. Under 100 reads like a quick personal note.` });
  if (CLICHE.test(text)) notes.push({ level: 'tip', text: `"${text.match(CLICHE)![0]}" sounds like a template. Open with something specific to them instead.` });
  const buzz = [...new Set((text.match(BUZZ) ?? []).map((w) => w.toLowerCase()))];
  if (buzz.length > 0) notes.push({ level: 'tip', text: `Swap sales words for plain ones: ${buzz.slice(0, 3).map((w) => `"${w}"`).join(', ')}.` });
  if ((bodyHtml.match(/<li\b/gi) ?? []).length >= 3) notes.push({ level: 'tip', text: 'Bullet lists look like a brochure. Two short sentences read more personally.' });
  if (wordCount > 0 && !/\?/.test(text)) notes.push({ level: 'tip', text: 'End with one simple question, so it\'s easy to reply.' });
  return notes;
}
