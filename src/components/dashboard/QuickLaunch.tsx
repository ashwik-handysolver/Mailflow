import { Play } from 'lucide-react';
import { EmailTemplate } from '../../types/outreach';
import { Card, CardAction } from '../ui/Card';

/** Most-used templates, one click from Quick Outreach. */
export function QuickLaunch({ templates, onSend, onNew }: { templates: EmailTemplate[]; onSend: (id: string) => void; onNew: () => void }) {
  return (
    <Card aria-label="Quick Launch templates" className="px-5 pb-4 pt-4">
      <header className="flex min-h-7 items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-ink">Quick Launch templates</h2>
        {templates.length === 0 && <CardAction onClick={onNew}>Create template</CardAction>}
      </header>
      {templates.length === 0 ? (
        <p className="mt-1 text-xs text-ink-3">Templates you create will appear here, ready to send.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {templates.map((t) => (
            <li key={t.id} className="flex max-w-full items-center gap-2.5 rounded-full bg-subtle py-1 pl-3.5 pr-1">
              <span className="min-w-0 truncate text-xs font-medium text-ink" title={t.subject}>
                {t.name}
              </span>
              <button
                type="button"
                onClick={() => onSend(t.id)}
                aria-label={'Send ' + t.name}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-ink px-2.5 text-[11px] font-medium text-canvas transition-all duration-150 ease-out hover:opacity-90 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Play className="size-2.5 fill-current" aria-hidden="true" />
                Send
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
