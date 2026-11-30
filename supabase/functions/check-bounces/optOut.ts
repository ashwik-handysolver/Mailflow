// Decides whether an incoming reply asks to stop receiving email. Pure, so it is unit tested.

export interface IncomingMail {
  subject: string;
  text: string;
  html: string;
  /** Lower-cased header names. */
  headers: Record<string, string>;
}

/** Only what the sender typed: drops quoted originals, which always contain our own opt-out line. */
export function newText(mail: Pick<IncomingMail, 'text' | 'html'>): string {
  const source = mail.text.trim() || htmlToLines(mail.html);
  const out: string[] = [];
  const lines = source.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const pair = `${line} ${(lines[i + 1] ?? '').trim()}`;
    if (/^>/.test(line)) break;
    if (/^-{2,}\s*(original message|forwarded message)/i.test(line) || /^_{10,}$/.test(line)) break;
    if (/^(on|le|el|am|il|em)\b.{5,200}\b(wrote|a écrit|escribió|schrieb|ha scritto|escreveu)\s*:/i.test(pair)) break;
    if (/^from:\s.+/i.test(line) && /^(sent|date|to):/i.test((lines[i + 1] ?? '').trim())) break;
    if (/just reply ["“]unsubscribe["”]/i.test(line)) break; // our own footer, unquoted
    if (line === '--') break; // signature
    out.push(line);
  }
  return out.join('\n').trim();
}

function htmlToLines(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<blockquote[\s\S]*$/i, '')
    .replace(/<div[^>]*(gmail_quote|divRplyFwdMsg|yahoo_quoted)[\s\S]*$/i, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;|&apos;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

const REQUEST = /\b(un-?\s?subscribe|opt(ing)?[\s-]?(me )?out|remove me|take me off|stop (emailing|mailing|contacting|messaging|sending)|(don't|do not) (email|mail|contact|message) me)\b/i;
const NEGATED = /\b(don't|do not|didn't|did not|won't|not)\b[^.!?\n]{0,25}\b(un-?\s?subscribe|opt[\s-]?out|remove me)/i;
/** The word used about something else: "our unsubscribe rate". */
const ABOUT = /\bunsubscribe (rate|rates|page|flow|numbers|metrics|feature)\b/i;
/** A line that is nothing but the request. */
const ALONE = /^["'“”]?(please[,\s]+)?(un-?\s?subscribe|stop|opt[\s-]?out|remove( me)?)([\s,]+(me|us))?([\s,]+(please|thanks|thank you))*["'“”]?[.!]*$/i;

export function isOptOut(mail: IncomingMail): boolean {
  const auto = (mail.headers['auto-submitted'] ?? 'no').toLowerCase();
  // Vacation replies and list traffic aren't a person asking to stop.
  if (auto !== 'no' || /^(bulk|list|junk|auto_reply)$/i.test(mail.headers['precedence'] ?? '') || mail.headers['x-autoreply']) return false;
  // Mail apps that honour List-Unsubscribe by email send exactly this subject. "Re: ..." is a normal reply.
  if (/^\s*unsubscribe\s*$/i.test(mail.subject)) return true;

  const text = newText(mail).replace(/[’‘]/g, "'");
  if (text.split('\n').slice(0, 8).some((l) => ALONE.test(l.trim()))) return true;
  if (text.split(/\s+/).filter(Boolean).length > 40) return false; // a real conversation: leave it to a person
  return REQUEST.test(text) && !NEGATED.test(text) && !ABOUT.test(text);
}
