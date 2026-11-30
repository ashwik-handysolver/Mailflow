import { ReactNode } from 'react';
import { ChevronRight, Mail } from 'lucide-react';
import { LeadStatus } from '../../types/outreach';
import { LEAD_STATUS_COLOR } from '../common/StatusBadge';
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
        <span className="absolute left-0">0%</span>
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
  gauge,
  issues,
  rows,
  headerAction,
  fallback,
}: {
  atRisk: boolean;
  /** Connected sending identity, shown as a chip. */
  mailbox?: { label: string; note: string; ok: boolean };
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
    <Card aria-label="Deliverability">
      <CardHeader
        title="Deliverability"
        className="px-5 pt-4"
        meta={null}
        action={
          <span className="flex items-center gap-2">
            <span className={cn('text-xs', atRisk ? 'font-medium text-danger' : 'text-ink-3')}>{atRisk ? 'At risk' : issues.length > 0 ? 'Needs review' : gauge ? 'Healthy' : 'No sends yet'}</span>
            {headerAction}
          </span>
        }
      />
      <div className="px-5 pb-4 pt-2">
        {gauge ? <BounceGauge {...gauge} /> : <p className="text-xs text-ink-3">Nothing sent in this period, so there is no bounce rate yet.</p>}

        {issues.length > 0 && (
          <div className={cn('mt-4 rounded-lg px-3.5', critical ? 'bg-danger-soft/70' : 'bg-warning-soft/70')}>
            <ul className="divide-y divide-ink/5">
              {issues.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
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
              {mailbox && (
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
              )}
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
/* Next steps: lead tasks, one quiet row each. */

export function NextSteps({ items }: { items: ActItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="divide-y divide-line">
      {items.map((t) => (
        <li key={t.id} className="flex items-center gap-3 px-5 py-2.5 transition-all duration-150 ease-out hover:bg-subtle/60">
          <button type="button" onClick={t.onOpen} className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <span className="block truncate text-ui text-ink">
              {t.title} <span className="tabular-nums text-ink-3">{t.count}</span>
            </span>
            {t.why && <span className="block truncate text-xs text-ink-3">{t.why}</span>}
          </button>
          {t.action && (
            <button
              type="button"
              onClick={t.action.onClick}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md text-xs font-medium text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {t.action.label}
              <ChevronRight className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Pipeline: one segmented bar and a legend that filters Leads. */

const STAGES: LeadStatus[] = ['New', 'Contacted', 'Interested', 'Follow-up', 'Converted', 'Not Interested'];

export function PipelineSnapshot({ counts, onSelect }: { counts: Record<LeadStatus, number>; onSelect: (s: LeadStatus) => void }) {
  const max = Math.max(...STAGES.map((s) => counts[s]));
  if (max === 0) return <p className="px-5 pb-4 text-xs text-ink-3">No leads yet</p>;
  return (
    <ul className="px-3 pb-3">
      {STAGES.filter((s) => counts[s] > 0).map((s) => (
        <li key={s}>
          <button
            type="button"
            onClick={() => onSelect(s)}
            className="flex h-7 w-full items-center gap-3 rounded-md px-2 text-xs transition-all duration-150 ease-out hover:bg-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="w-24 shrink-0 text-left text-ink-3">{s}</span>
            <span className="h-1 flex-1" aria-hidden="true">
              <span className="block h-full min-w-1 rounded-full" style={{ width: (counts[s] / max) * 100 + '%', background: LEAD_STATUS_COLOR[s] }} />
            </span>
            <span className="w-5 shrink-0 text-right font-medium tabular-nums text-ink">{counts[s]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
