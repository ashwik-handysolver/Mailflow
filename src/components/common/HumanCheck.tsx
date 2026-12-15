import { CircleCheck, Lightbulb, TriangleAlert } from 'lucide-react';
import { checkHuman } from '../../utils/humanCheck';

/** "Does this read like a person wrote it?" notes for a draft, fixes first. */
export function HumanCheck({ subject, bodyHtml, attachments = 0 }: { subject: string; bodyHtml: string; attachments?: number }) {
  if (!subject.trim() && !bodyHtml.replace(/<[^>]+>/g, '').trim()) return null;
  const notes = checkHuman(subject, bodyHtml, { attachments }).sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
  return (
    <section aria-label="Writing check" className="rounded-lg border border-line bg-surface px-3.5 py-3">
      <p className="text-xs font-medium text-ink-2">Reads like a person wrote it?</p>
      {notes.length === 0 ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-2">
          <CircleCheck className="size-3.5 shrink-0 text-success" strokeWidth={1.75} aria-hidden="true" />
          Looks natural: short, plain and easy to reply to.
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {notes.map((n) => (
            <li key={n.text} className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2">
              {n.level === 'fix' ? (
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} aria-label="Fix" />
              ) : (
                <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-ink-3" strokeWidth={1.75} aria-label="Tip" />
              )}
              {n.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
