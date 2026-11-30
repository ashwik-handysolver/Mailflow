import { ChevronUp, Megaphone, Trash2, X, Zap } from 'lucide-react';
import { createPortal } from 'react-dom';
import { LeadStatus } from '../../types/outreach';
import { LEAD_STATUS_COLOR } from '../common/StatusBadge';
import { Menu } from '../ui/Menu';
import { LEAD_STATUSES } from './LeadForm';

const item =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-500 dark:text-zinc-700 dark:hover:bg-black/5 dark:hover:text-zinc-900';

/** Floating actions for the selected leads. */
export function BulkDock({
  count,
  onEmail,
  onCampaign,
  onStatus,
  onDelete,
  onClear,
}: {
  count: number;
  onEmail: () => void;
  onCampaign: () => void;
  onStatus: (s: LeadStatus) => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 sm:bottom-8">
      <div
        role="toolbar"
        aria-label="Bulk actions"
        className="pointer-events-auto flex max-w-full animate-slide-up items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-2 text-white shadow-2xl sm:gap-2 sm:px-4 sm:py-2.5 dark:border-zinc-300 dark:bg-zinc-100 dark:text-zinc-900"
      >
        <span className="whitespace-nowrap pl-2 text-xs font-medium tabular-nums" aria-live="polite">
          {count} <span className="max-sm:sr-only">selected</span>
        </span>
        <span className="mx-1 h-5 w-px shrink-0 bg-white/15 dark:bg-black/15" aria-hidden="true" />
        <button
          type="button"
          onClick={onEmail}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-orange-500 dark:bg-zinc-900 dark:text-white dark:hover:bg-zinc-700"
        >
          <Zap className="size-4 text-orange-600 dark:text-orange-500" strokeWidth={1.75} aria-hidden="true" />
          Send Email
        </button>
        <button type="button" onClick={onCampaign} aria-label="Add to campaign" title="Opens a new campaign with these leads" className={item}>
          <Megaphone className="size-4" strokeWidth={1.5} aria-hidden="true" />
          <span className="max-md:hidden">Add to campaign</span>
        </button>
        <Menu
          align="start"
          items={LEAD_STATUSES.map((s) => ({
            label: s,
            icon: <span className="size-2 rounded-full" style={{ background: LEAD_STATUS_COLOR[s] }} />,
            onSelect: () => onStatus(s),
          }))}
          trigger={(p) => (
            <button type="button" {...p} className={item}>
              <span className="max-sm:hidden">Mark </span>
              <span className="-ml-0.5 first-letter:uppercase">status</span>
              <ChevronUp className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        />
        <button type="button" onClick={onDelete} aria-label="Delete selected leads" title="Delete" className={item}>
          <Trash2 className="size-4 text-rose-400 dark:text-rose-600" strokeWidth={1.5} aria-hidden="true" />
          <span className="max-md:hidden">Delete</span>
        </button>
        <button type="button" onClick={onClear} aria-label="Clear selection" title="Clear selection" className={item}>
          <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body
  );
}
