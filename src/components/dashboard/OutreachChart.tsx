import { useId, useMemo } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Rectangle, ResponsiveContainer, Tooltip, TooltipContentProps, XAxis, YAxis } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import { DayPoint } from '../../utils/outreachAnalytics';

/** Hard-bounce rates above this damage sender reputation. */
export const BOUNCE_LIMIT = 2;

/**
 * One stacked bar per period; height is every email attempted. Opens are counted
 * on the day the email was sent, so "Opened" is always part of delivered.
 */
const SERIES = [
  { key: 'opened', label: 'Opened', color: 'var(--color-series-opened)' },
  { key: 'unopened', label: 'Delivered, not opened', color: 'var(--color-series-delivered)' },
  { key: 'lost', label: 'Bounced or failed', color: 'var(--color-series-lost)' },
] as const;

export const VOLUME_LEGEND = SERIES;

type SeriesKey = (typeof SERIES)[number]['key'];
type Point = DayPoint & { end: string } & Record<SeriesKey, number>;

const SUM_KEYS = ['attempted', 'sent', 'delivered', 'failed', 'hardBounces', 'softBounces', 'openEligible', 'uniqueOpens', 'totalOpens'] as const;
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', opts);

/** Long ranges are grouped into weeks so marks stay readable. */
function group(points: DayPoint[]): { data: Point[]; weekly: boolean } {
  const shape = (p: DayPoint & { end: string }): Point => ({
    ...p,
    opened: p.uniqueOpens,
    unopened: Math.max(0, p.delivered - p.uniqueOpens),
    lost: p.hardBounces + p.softBounces + p.failed,
  });
  if (points.length <= 31) return { data: points.map((p) => shape({ ...p, end: p.date })), weekly: false };
  const data: Point[] = [];
  for (let i = 0; i < points.length; i += 7) {
    const chunk = points.slice(i, i + 7);
    const sum = { ...chunk[0], end: chunk[chunk.length - 1].date };
    for (const p of chunk.slice(1)) for (const k of SUM_KEYS) sum[k] += p[k];
    data.push(shape(sum));
  }
  return { data, weekly: true };
}

const periodLabel = (p: Point, weekly: boolean) =>
  weekly
    ? fmt(p.date, { month: 'short', day: 'numeric' }) + ' – ' + fmt(p.end, { month: 'short', day: 'numeric' })
    : fmt(p.date, { weekday: 'short', month: 'short', day: 'numeric' });

interface SegmentProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  payload?: Point;
}

/** The stack reads as one slender capsule: round ends, 2px gaps between segments. */
function Segment({ seriesKey, payload, x = 0, y = 0, width = 0, height, fill }: SegmentProps & { seriesKey: SeriesKey }) {
  if (!height || !payload) return <g />;
  const present = SERIES.filter((s) => payload[s.key] > 0);
  const first = present[0]?.key === seriesKey;
  const last = present[present.length - 1]?.key === seriesKey;
  const gap = last ? 0 : Math.min(2, height / 2);
  const r = width / 2;
  return <Rectangle x={x} y={y + gap} width={width} height={height - gap} fill={fill} radius={[last ? r : 0, last ? r : 0, first ? r : 0, first ? r : 0]} />;
}

export type ChartView = 'bars' | 'area';

export function OutreachChart({ points, summary, view = 'bars' }: { points: DayPoint[]; summary: string; view?: ChartView }) {
  const { data, weekly } = useMemo(() => group(points), [points]);
  const hoverId = useId().replace(/:/g, '');
  const tickOpts: Intl.DateTimeFormatOptions =
    points.length <= 14 ? { weekday: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' };
  const tick = { fontSize: 11, fill: 'var(--color-ink-3)' };

  return (
    <figure className="m-0 h-full">
      <figcaption className="sr-only">
        {summary}
        {weekly ? ' Grouped by week.' : ''}
      </figcaption>
      {/* The same data as a table for screen readers. */}
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              <th>Period</th>
              {SERIES.map((s) => (
                <th key={s.key}>{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data
              .filter((p) => p.attempted > 0)
              .map((p) => (
                <tr key={p.date}>
                  <th>{periodLabel(p, weekly)}</th>
                  {SERIES.map((s) => (
                    <td key={s.key}>{p[s.key]}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="h-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          {view === 'area' ? (
          <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
            <defs>
              {SERIES.map((s) => (
                <linearGradient key={s.key} id={hoverId + s.key} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0.04} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="date" tickFormatter={(v: string) => fmt(v, tickOpts)} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--color-line-strong)' }} minTickGap={36} tickMargin={8} />
            <YAxis allowDecimals={false} tickCount={4} tick={tick} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={(props) => <ChartTooltip {...props} weekly={weekly} />} cursor={{ stroke: 'var(--color-line-strong)' }} />
            {/* Monotone curves never overshoot, so a quiet day still reads as zero. */}
            {/* Failures sit on the baseline and empty series are dropped, so red never outlines healthy sends. */}
            {[SERIES[2], SERIES[0], SERIES[1]].filter((s) => data.some((p) => p[s.key] > 0)).map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stackId="v" stroke={s.color} strokeWidth={1.75} fill={'url(#' + hoverId + s.key + ')'} activeDot={{ r: 3, strokeWidth: 0 }} isAnimationActive={false} />
            ))}
          </AreaChart>
          ) : (
          <BarChart data={data} barCategoryGap="28%" margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
            <defs>
              <linearGradient id={hoverId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-ink)" stopOpacity={0} />
                <stop offset="100%" stopColor="var(--color-ink)" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis dataKey="date" tickFormatter={(v: string) => fmt(v, tickOpts)} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--color-line-strong)' }} minTickGap={36} tickMargin={8} />
            <YAxis allowDecimals={false} tickCount={4} tick={tick} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={(props) => <ChartTooltip {...props} weekly={weekly} />} cursor={{ fill: 'url(#' + hoverId + ')' }} />
            {SERIES.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color}
                stackId="v"
                maxBarSize={12}
                // Low volume: a fixed 12px pill, so a lone day looks intended.
                barSize={points.reduce((n, p) => n + p.sent, 0) < 10 ? 12 : undefined}
                shape={(props: unknown) => <Segment {...(props as SegmentProps)} seriesKey={s.key} />}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function ChartTooltip({ active, payload, weekly }: TooltipContentProps<ValueType, NameType> & { weekly: boolean }) {
  const p = payload?.[0]?.payload as Point | undefined;
  if (!active || !p) return null;
  const rows: [string, number, string?][] = [
    ['Opened', p.opened, SERIES[0].color],
    ['Delivered, not opened', p.unopened, SERIES[1].color],
    ['Hard bounced', p.hardBounces, SERIES[2].color],
    ['Soft bounced', p.softBounces, SERIES[2].color],
    ['Failed', p.failed, SERIES[2].color],
  ];
  const shown = rows.filter(([, v]) => v > 0);
  return (
    <div className="min-w-[188px] rounded-lg border border-line bg-surface px-3 py-2.5 shadow-overlay">
      <p className="flex justify-between gap-4 text-xs font-medium text-ink">
        {periodLabel(p, weekly)}
        <span className="tabular-nums text-ink-3">{p.attempted} attempted</span>
      </p>
      {shown.length > 0 && (
        <dl className="mt-1.5 space-y-1">
          {shown.map(([k, v, color]) => (
            <div key={k} className="flex items-center justify-between gap-4 text-xs">
              <dt className="flex items-center gap-1.5 text-ink-3">
                <span className="size-1.5 rounded-full" style={{ background: color }} aria-hidden="true" />
                {k}
              </dt>
              <dd className="font-medium tabular-nums text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
