import { ReactNode, useState } from 'react';
import { cn } from '../../lib/cn';
import { DayPoint, pct, Summary } from '../../utils/outreachAnalytics';
import { Button } from '../ui/Button';
import { Card, CARD } from '../ui/Card';
import { BOUNCE_LIMIT, OutreachChart, VOLUME_LEGEND } from './OutreachChart';

/** Below this many emails a rate is too noisy to read much into. */
export const LOW_SAMPLE = 10;

export type FunnelStage = 'sent' | 'delivered' | 'opened' | 'bounced' | 'failed';

/** "86%" with enough data, otherwise "6 of 7" so a tiny sample never looks like a strong result. */
export function rateText(num: number, den: number): string {
  if (den === 0) return '—';
  return den < LOW_SAMPLE ? num + ' of ' + den : rate(num, den);
}

const rate = (n: number, d: number) => (d > 0 ? pct(n, d)!.toFixed(1) + '%' : '—');

/** Micro-badge that explains a metric when clicked. */
function Note({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex shrink-0" onBlur={() => setOpen(false)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative z-10 rounded-full bg-subtle px-1.5 text-[10px] font-medium leading-4 text-ink-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {label}
      </button>
      {open && (
        <span role="status" className="absolute left-2 top-10 z-40 w-52 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-normal leading-relaxed text-ink-2 shadow-overlay">
          {children}
        </span>
      )}
    </span>
  );
}

/** A figure and its ratio. The whole tile opens the emails behind it. */
function Kpi({
  label,
  tip,
  value,
  context,
  aside,
  tone = 'default',
  onClick,
}: {
  label: string;
  tip?: ReactNode;
  value: string;
  context: ReactNode;
  /** Secondary control that sits above the tile's hit area. */
  aside?: ReactNode;
  tone?: 'default' | 'danger';
  onClick?: () => void;
}) {
  return (
    <div className={cn(CARD, 'relative min-w-0 p-4 transition-[border-color] duration-150 ease-out', onClick && 'hover:border-line-strong')}>
      {onClick && (
        <button
          type="button"
          onClick={onClick}
          aria-label={label + ': ' + value + '. View emails'}
          className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      )}
      <div className="flex h-4 items-center justify-between gap-2 text-xs font-medium text-ink-3">
        <span className="whitespace-nowrap">{label}</span>
        {tip && <Note label="Estimate">{tip}</Note>}
      </div>
      <p className={cn('mt-1 text-2xl font-semibold leading-8 tracking-tight tabular-nums', tone === 'danger' ? 'text-danger' : 'text-ink')}>{value}</p>
      <div className="mt-1 flex h-4 items-center justify-between gap-2 whitespace-nowrap text-xs tabular-nums text-ink-3">
        <span className="truncate font-mono tracking-tight">{context}</span>
        {aside && <span className="relative z-10 shrink-0">{aside}</span>}
      </div>
    </div>
  );
}

const textLink = 'font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

export function FunnelHero({
  cur,
  series,
  onOpenStage,
  onEnableTracking,
  emptyRangeLabel,
  onCompose,
  onWiderRange,
  onNarrowRange,
}: {
  cur: Summary;
  series: DayPoint[];
  onOpenStage: (stage: FunnelStage) => void;
  onEnableTracking: () => void;
  /** e.g. "Oct 22 – Nov 20", used when nothing was sent. */
  emptyRangeLabel: string;
  onCompose: () => void;
  /** Switches to a longer range; omitted when already on the longest preset. */
  onWiderRange?: () => void;
  /** Switches to 7 days; passed only when every send in range happened in the last week. */
  onNarrowRange?: () => void;
}) {
  if (cur.attempted === 0) {
    return (
      <Card aria-labelledby="funnel-title" className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="funnel-title" className="text-sm font-medium text-ink">
            No emails sent in this period
          </h2>
          <p className="mt-0.5 text-xs tabular-nums text-ink-3">{emptyRangeLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          {onWiderRange && (
            <Button variant="secondary" size="sm" onClick={onWiderRange}>
              Show 90 days
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={onCompose}>
            Compose email
          </Button>
        </div>
      </Card>
    );
  }

  const tracked = cur.openEligible > 0;
  const bounced = cur.hardBounces + cur.softBounces;
  const overLimit = cur.sent > 0 && pct(cur.hardBounces, cur.sent)! > BOUNCE_LIMIT;
  const lowSample = cur.sent < LOW_SAMPLE || (tracked && cur.openEligible < LOW_SAMPLE);
  const activeDays = series.filter((p) => p.attempted > 0).length;
  const sparse = series.length > 7 && activeDays <= 3;
  const summary =
    cur.sent + ' emails sent, ' + cur.delivered + ' delivered, ' + bounced + ' bounced, ' + cur.failed + ' failed' +
    (tracked ? ', ' + cur.uniqueOpens + ' of ' + cur.openEligible + ' tracked emails opened.' : '.');

  return (
    <section aria-labelledby="funnel-title" className="space-y-4">
      <h2 id="funnel-title" className="sr-only">
        Outreach overview
      </h2>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Kpi
          label="Sent"
          value={String(cur.sent)}
          context={cur.sent + ' / ' + cur.attempted + (cur.failed > 0 ? '' : ' accepted')}
          onClick={cur.sent > 0 ? () => onOpenStage('sent') : undefined}
          aside={
            cur.failed > 0 ? (
              <button type="button" onClick={() => onOpenStage('failed')} className={textLink}>
                {cur.failed} failed
              </button>
            ) : undefined
          }
        />
        <Kpi
          label="Delivered"
          value={rate(cur.delivered, cur.sent)}
          context={cur.delivered + ' / ' + cur.sent + ' sent'}
          onClick={cur.delivered > 0 ? () => onOpenStage('delivered') : undefined}
        />
        <Kpi
          label="Open rate"
          tip="Opens are detected by a tracking pixel. Mail apps that preload or block images can inflate or hide them."
          value={tracked ? rate(cur.uniqueOpens, cur.openEligible) : '—'}
          context={tracked ? cur.uniqueOpens + ' / ' + cur.openEligible + ' opened' : 'Not tracked'}
          onClick={cur.uniqueOpens > 0 ? () => onOpenStage('opened') : undefined}
          aside={
            tracked ? undefined : (
              <button type="button" onClick={onEnableTracking} className={textLink}>
                Turn on
              </button>
            )
          }
        />
        <Kpi
          label="Bounce rate"
          value={rate(bounced, cur.sent)}
          context={cur.hardBounces + ' / ' + cur.sent + ' hard'}
          tone={overLimit ? 'danger' : 'default'}
          onClick={bounced > 0 ? () => onOpenStage('bounced') : undefined}
        />
      </div>

      <Card aria-label="Sending volume and engagement" className="px-5 pb-4 pt-4">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="text-sm font-medium text-ink">Sending volume</h2>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Legend">
            {VOLUME_LEGEND.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5 text-xs text-ink-3">
                <span className="size-1.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                {s.label}
              </li>
            ))}
          </ul>
        </header>
        <div className="mt-4 h-[190px]">
          <OutreachChart points={series} summary={summary} />
        </div>
        {(lowSample || sparse) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 border-t border-line pt-2 text-[11px] tabular-nums text-ink-3">
            <span>{lowSample ? 'Small sample, rates will shift' : ''}</span>
            <span>
              {sparse && 'Sent on ' + activeDays + ' of ' + series.length + ' days'}
              {sparse && onNarrowRange && (
                <>
                  {' · '}
                  <button type="button" onClick={onNarrowRange} className={textLink}>
                    View 7 days
                  </button>
                </>
              )}
            </span>
          </div>
        )}
      </Card>
    </section>
  );
}
