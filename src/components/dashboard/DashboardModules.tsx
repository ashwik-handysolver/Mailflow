import { ReactNode } from 'react';
import { ChevronRight, Mail } from 'lucide-react';
import { Lead } from '../../types/outreach';
import { formatRelativeTime } from '../../utils/analytics';
import { Avatar } from '../ui/Misc';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';

export { SkeletonRows, InlineError } from '../ui/Feedback';

export type Severity = 'critical' | 'warning' | 'task';

export interface ActItem {
  id: string;
  severity: Severity;
  title: string;
  /** Short reason, only when it adds information beyond the title. */
  why?: string;
  count: number;
  /** Opens the affected records. */
  onOpen: () => void;
  /** Names what opening shows, e.g. "Review 1 bounced lead". */
  openLabel?: string;
  /** The one direct action, e.g. "Email them". */
  action?: { label: string; onClick: () => void };
}

export interface HealthRow {
  label: string;
  value: ReactNode;
  tone?: 'ok' | 'warn' | 'bad' | 'muted';
  /** 0–1 meter (e.g. today's capacity). */
  meter?: number;
  action?: { label: string; onClick: () => void };
}

export type LiveState = 'active' | 'attention' | 'simulation' | 'loading' | 'unknown';

const GOOD = 'bg-emerald-50 text-emerald-700 border-emerald-200/60 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/40';
const WARN = 'bg-amber-50 text-amber-800 border-amber-200/60 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/40';
const QUIET = 'bg-subtle text-ink-3 border-line';

const LIVE: Record<LiveState, { label: string; pill: string; ping: boolean }> = {
  active: { label: 'Sending active', pill: GOOD, ping: true },
  attention: { label: 'Attention required', pill: WARN, ping: true },
  simulation: { label: 'Simulation mode', pill: QUIET, ping: false },
  loading: { label: 'Checking mailbox', pill: QUIET, ping: false },
  unknown: { label: 'Mailbox status unavailable', pill: QUIET, ping: false },
};

/** Mailbox status beside the greeting. */
export function LiveBadge({ state }: { state: LiveState }) {
  const s = LIVE[state];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', s.pill)}>
      <span className="relative flex size-1.5" aria-hidden="true">
        {s.ping && <span className={'absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60'} />}
        <span className={'relative inline-flex size-1.5 rounded-full bg-current'} />
      </span>
      {s.label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Deliverability: the bounce gauge, what needs fixing, and mailbox details in one panel. */

/** 4px track: the fill is the rate, the tick is the limit, the tinted stretch is the danger zone. */
function BounceGauge({ value, hard, sent, limit }: { value: number; hard: number; sent: number; limit: number }) {
  const max = Math.max(limit * 5, Math.ceil(value));
  const over = value > limit;
  const at = (v: number) => Math.min(100, (v / max) * 100) + '%';
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <p className="text-ink-3">
          Hard bounces: <span className={cn('font-semibold tabular-nums', over ? 'text-danger' : 'text-ink')}>{value.toFixed(1)}%</span>
        </p>
        <p className="font-mono tracking-tight tabular-nums text-ink-3">
          {hard} / {sent}
        </p>
      </div>
      <div
        className="relative mt-2 h-1 rounded-full bg-muted"
        role="meter"
        aria-label="Hard-bounce rate"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(1))}
        aria-valuetext={value.toFixed(1) + '%, limit ' + limit + '%'}
      >
        <span className="absolute inset-y-0 right-0 rounded-r-full bg-danger/15" style={{ left: at(limit) }} />
        <span className={cn('absolute inset-y-0 left-0 rounded-full', over ? 'bg-danger' : 'bg-success')} style={{ width: at(value) }} />
        <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink ring-2 ring-surface" style={{ left: at(limit) }} />
      </div>
      <div className="relative mt-2 h-4 text-2xs tabular-nums text-ink-3" aria-hidden="true">
        {limit / max > 0.18 && <span className="absolute left-0">0%</span>}
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(limit) }}>
          {limit}% limit
        </span>
        <span className="absolute right-0">{max}%</span>
      </div>
    </div>
  );
}

export function DeliverabilityPanel({
  atRisk,
  mailbox,
  quota,
  gauge,
  issues,
  rows,
  headerAction,
  fallback,
}: {
  atRisk: boolean;
  /** Connected sending identity, shown as a chip. */
  mailbox?: { label: string; note: string; ok: boolean };
  quota?: { sent: number; limit: number };
  /** Null when nothing was sent in the period. */
  gauge: { value: number; hard: number; sent: number; limit: number } | null;
  issues: ActItem[];
  rows: HealthRow[];
  headerAction?: ReactNode;
  /** Loading or error state for the mailbox details. */
  fallback?: ReactNode;
}) {
  const critical = issues.some((i) => i.severity === 'critical');
  return (
    <Card aria-label="Sender account">
      <CardHeader
        title="Sender account"
        className="px-5 pt-4"
        meta={null}
        action={
          <span className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 text-xs font-medium',
                atRisk ? 'text-danger' : issues.length > 0 ? 'text-warning' : gauge ? 'text-success' : 'text-ink-3'
              )}
            >
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {atRisk ? 'At risk' : issues.length > 0 ? 'Needs review' : gauge ? 'Healthy' : 'No sends yet'}
            </span>
            {headerAction}
          </span>
        }
      />
      <div className="px-5 pb-4 pt-2">
        {!fallback && mailbox && (
          <div className="mb-4">
            <div className="flex items-center gap-2.5 rounded-lg bg-subtle/70 px-3 py-2">
              <Mail className="size-4 shrink-0 text-ink-3" strokeWidth={1.5} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink" title={mailbox.label}>
                {mailbox.label}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs text-ink-3">
                <span className={cn('size-1.5 rounded-full', mailbox.ok ? 'bg-emerald-500' : 'bg-ink-4')} aria-hidden="true" />
                {mailbox.note}
              </span>
            </div>
            {quota && (
              <div className="mt-3">
                <p className="text-xs tabular-nums text-ink-3" title="Resets at 00:00 UTC">
                  <span className="font-medium text-ink">
                    {quota.sent} of {quota.limit}
                  </span>{' '}
                  sent today ({Math.max(0, quota.limit - quota.sent)} remaining)
                </p>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div className={cn('h-full rounded-full', quota.sent >= quota.limit ? 'bg-warning' : 'bg-ink')} style={{ width: (quota.limit > 0 ? Math.min(1, quota.sent / quota.limit) : 0) * 100 + '%' }} />
                </div>
              </div>
            )}
          </div>
        )}
        {gauge ? <BounceGauge {...gauge} /> : <p className="text-xs text-ink-3">Nothing sent in this period, so there is no bounce rate yet.</p>}

        {issues.length > 0 && (
          <div className={cn('mt-4 rounded-lg px-3.5', critical ? 'bg-danger-soft/70' : 'bg-warning-soft/70')}>
            <ul className="divide-y divide-ink/5">
              {issues.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5">
                  <div className="min-w-36 flex-1">
                    <p className="text-ui font-medium text-ink">{i.title}</p>
                    {i.why && <p className="text-xs text-ink-2 [overflow-wrap:anywhere]">{i.why}</p>}
                  </div>
                  <Button variant="secondary" size="sm" className="shrink-0" onClick={i.onOpen}>
                    {i.openLabel ?? 'Review'}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4">
          {fallback ?? (
            <>
              {/* Label over value in a tight grid, so the eye never crosses a gap. */}
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                {rows.map((r) => (
                  <div key={r.label} className="min-w-0">
                    <dt className="text-xs text-ink-3">{r.label}</dt>
                    <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-medium tabular-nums">
                      <span className={cn('[overflow-wrap:anywhere]', r.tone === 'bad' ? 'text-danger' : r.tone === 'warn' ? 'text-warning' : 'text-ink-2')}>{r.value}</span>
                      {r.action && (
                        <button type="button" onClick={r.action.onClick} className="text-ink underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                          {r.action.label}
                        </button>
                      )}
                    </dd>
                    {r.meter !== undefined && (
                      <dd className="mt-1 h-1 max-w-24 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <span className={cn('block h-full', r.meter >= 1 ? 'bg-warning' : 'bg-ink-3')} style={{ width: Math.min(1, r.meter) * 100 + '%' }} />
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Action queue: who to email next, and what to send them. */

const QUEUE_SIZE = 3;
const small = 'text-[11px] font-medium text-ink-3';
const rowLink = 'shrink-0 rounded text-xs font-medium text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

export function ActionQueue({
  due,
  tasks,
  onOpenLead,
  onFollowUp,
}: {
  /** Leads whose follow-up is due, longest-waiting first. */
  due: Lead[];
  /** Other lead tasks. */
  tasks: ActItem[];
  onOpenLead: (id: string) => void;
  onFollowUp: (ids: string[]) => void;
}) {
  return (
    <Card aria-label="Action queue" className="overflow-hidden">
      <CardHeader title="Action queue" className="px-5 pt-4" meta={null} />

      <section aria-label="Pending follow-ups" className="pt-1.5">
        <div className="flex h-7 items-center justify-between px-5">
          <h3 className={small}>
            Pending follow-ups <span className="tabular-nums">{due.length}</span>
          </h3>
          {due.length > 1 && (
            <button type="button" onClick={() => onFollowUp(due.map((l) => l.id))} className={rowLink}>
              Email all {due.length}
            </button>
          )}
        </div>
        {due.length === 0 ? (
          <p className="px-5 pb-3 text-xs text-ink-2">You're caught up. No follow-ups are due.</p>
        ) : (
          <ul className="pb-1.5">
            {due.slice(0, QUEUE_SIZE).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-5 py-1.5 transition-all duration-150 ease-out hover:bg-subtle/60">
                <button type="button" onClick={() => onOpenLead(l.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <Avatar name={l.fullName} status={l.status} className="size-7! text-[10px]!" />
                  <span className="min-w-0">
                    <span className="block truncate text-ui font-medium text-ink">{l.fullName}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {[l.company, l.lastContacted ? formatRelativeTime(l.lastContacted) : 'never contacted'].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
                <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onFollowUp([l.id])} aria-label={'Follow up with ' + l.fullName}>
                  Follow up
                </Button>
              </li>
            ))}
          </ul>
        )}
        {due.length > QUEUE_SIZE && <p className="px-5 pb-2.5 text-xs tabular-nums text-ink-3">and {due.length - QUEUE_SIZE} more</p>}
      </section>

      {tasks.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-5 py-2 transition-all duration-150 ease-out hover:bg-subtle/60">
              <button type="button" onClick={t.onOpen} className="min-w-0 flex-1 truncate rounded text-left text-ui text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                {t.title} <span className="tabular-nums text-ink-3">{t.count}</span>
              </button>
              {t.action && (
                <button type="button" onClick={t.action.onClick} className={cn(rowLink, 'inline-flex items-center gap-0.5')}>
                  {t.action.label}
                  <ChevronRight className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

    </Card>
  );
}
