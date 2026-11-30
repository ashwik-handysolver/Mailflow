import { ReactNode, useState } from 'react';
import { AlertTriangle, ChevronDown, Inbox, MailOpen, MailX, PenSquare, Send, UserMinus } from 'lucide-react';
import { cn } from '../../lib/cn';
import { formatRelativeTime } from '../../utils/analytics';
import { ActivityEntry, EngagementFilter, LeadEngagement, mergeStream } from '../../utils/dashboardData';
import { Card, CardAction } from '../ui/Card';
import { Menu } from '../ui/Menu';
import { Avatar } from '../ui/Misc';

const FILTERS: { value: EngagementFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'opened', label: 'Opened' },
  { value: 'followup', label: 'Follow-up due' },
  { value: 'noresponse', label: 'No opens' },
  { value: 'bounced', label: 'Bounced' },
];

const ICON: Record<ActivityEntry['kind'], ReactNode> = {
  campaign: <Send />,
  bounce: <MailX />,
  opens: <MailOpen />,
  unsubscribe: <UserMinus />,
  failed: <AlertTriangle />,
};

const PAGE = 8;

type Tone = 'good' | 'bad' | 'warn' | 'quiet';
const TONE: Record<Tone, string> = {
  good: 'bg-success-soft text-success',
  bad: 'bg-danger-soft text-danger',
  warn: 'bg-warning-soft text-warning',
  quiet: 'bg-subtle text-ink-2',
};
function EventBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn('inline-flex h-[18px] shrink-0 items-center rounded-full px-1.5 text-[11px] font-medium tabular-nums', TONE[tone])}>{children}</span>;
}
const EVENT_BADGE: Record<ActivityEntry['kind'], [Tone, string]> = {
  campaign: ['quiet', 'Sent'],
  bounce: ['bad', 'Bounced'],
  opens: ['good', 'Opened'],
  unsubscribe: ['warn', 'Unsubscribed'],
  failed: ['bad', 'Failed'],
};
/** A lead's latest real outcome. Opens win over delivery; there is no reply data to show. */
function leadBadges(e: LeadEngagement): [Tone, string][] {
  const out: [Tone, string][] = [];
  if (e.opens > 0) out.push(['good', e.opens > 1 ? 'Opened ' + e.opens + '×' : 'Opened']);
  else if (e.bounced) out.push(['bad', 'Bounced']);
  else if (e.delivered > 0) out.push(['quiet', 'Delivered']);
  if (e.followUpDue) out.push(['warn', 'Follow-up due']);
  return out;
}

const ago = (t: number) => formatRelativeTime(new Date(t).toISOString());

/** Leads and events in one feed, newest first. A filter narrows it to leads, ranked by who to contact next. */
export function EngagementStream({
  leads,
  events,
  loading,
  onOpenLead,
  onOpenEvent,
  onFollowUp,
  onFullLog,
  periodLabel,
}: {
  leads: LeadEngagement[];
  events: ActivityEntry[];
  loading?: ReactNode;
  onOpenLead: (id: string) => void;
  onOpenEvent: (e: ActivityEntry) => void;
  onFollowUp: (ids: string[]) => void;
  onFullLog: () => void;
  /** e.g. "in last 30 days" */
  periodLabel: string;
}) {
  const [filter, setFilter] = useState<EngagementFilter>('all');
  const [all, setAll] = useState(false);
  const count = (f: EngagementFilter) => leads.filter((l) => l.filters.has(f)).length;
  const items = filter === 'all' ? mergeStream(leads, events) : leads.filter((l) => l.filters.has(filter)).map((lead) => ({ type: 'lead' as const, at: 0, lead }));
  const shown = all ? items : items.slice(0, PAGE);
  const emailable = filter === 'all' || filter === 'bounced' ? [] : leads.filter((l) => l.filters.has(filter) && !l.bounced);

  return (
    <Card aria-label="Live feed" className="overflow-hidden">
      <header className="flex items-center justify-between gap-2 px-5 pb-2 pt-4">
        <h2 className="truncate text-sm font-medium text-ink">Live feed</h2>
        <div className="-mr-2 flex shrink-0 items-center whitespace-nowrap">
          <Menu
            width={200}
            items={FILTERS.map((f) => ({
              label: f.value === 'all' ? f.label : f.label + ' (' + count(f.value) + ')',
              selected: filter === f.value,
              disabled: f.value !== 'all' && count(f.value) === 0,
              onSelect: () => {
                setFilter(f.value);
                setAll(false);
              },
            }))}
            trigger={(p) => (
              <button
                type="button"
                {...p}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {FILTERS.find((f) => f.value === filter)!.label}
                <ChevronDown className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          />
          <CardAction onClick={onFullLog}>Full log</CardAction>
        </div>
      </header>

      {loading ? (
        <div className="px-5 pb-4">{loading}</div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center px-5 py-8 text-center">
          <Inbox className="size-5 text-ink-4" strokeWidth={1.5} aria-hidden="true" />
          <p className="mt-2.5 text-xs font-medium text-ink-2">{filter === 'all' ? 'No activity ' + periodLabel : 'No matching leads'}</p>
          {filter === 'all' && <p className="mt-0.5 text-xs text-ink-3">Events and opens will appear here live</p>}
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((it) =>
            it.type === 'lead' ? (
              <LeadRow key={'l-' + it.lead.lead.id} e={it.lead} onOpen={onOpenLead} onFollowUp={onFollowUp} />
            ) : (
              <EventRow key={it.event.id} e={it.event} onOpen={onOpenEvent} />
            )
          )}
        </ul>
      )}

      {(items.length > PAGE || emailable.length > 0) && !loading && (
        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-xs font-medium text-ink-2">
          {items.length > PAGE ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="hover:text-ink">
              {all ? 'Show fewer' : 'Show all ' + items.length}
            </button>
          ) : (
            <span />
          )}
          {emailable.length > 0 && (
            <button type="button" onClick={() => onFollowUp(emailable.map((l) => l.lead.id))} className="hover:text-ink">
              Email these {emailable.length}
            </button>
          )}
        </footer>
      )}
    </Card>
  );
}

const rowClass = 'group relative transition-all duration-150 ease-out hover:bg-subtle/60 focus-within:bg-subtle/60';
const mainClass = 'flex w-full min-w-0 items-center gap-3 px-5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

function LeadRow({ e, onOpen, onFollowUp }: { e: LeadEngagement; onOpen: (id: string) => void; onFollowUp: (ids: string[]) => void }) {
  const at = e.lastOpenedAt ?? e.lastSentAt ?? (e.lead.lastContacted ? new Date(e.lead.lastContacted).getTime() : undefined);
  const action = !e.bounced;
  return (
    <li className={rowClass}>
      <button type="button" onClick={() => onOpen(e.lead.id)} title={[e.lead.email, e.reason].join(' · ')} className={mainClass}>
        <Avatar name={e.lead.fullName} status={e.lead.status} className="size-7! text-[10px]!" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui text-ink">
            <span className="font-medium">{e.lead.fullName}</span>
            {e.lead.company && <span className="text-ink-3"> {e.lead.company}</span>}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1">
            {leadBadges(e).map(([tone, label]) => (
              <EventBadge key={label} tone={tone}>
                {label}
              </EventBadge>
            ))}
          </span>
        </span>
        {at && (
          <time
            className={cn('shrink-0 text-2xs tabular-nums text-ink-3', action && '[@media(hover:none)]:mr-9 group-hover:invisible group-focus-within:invisible [@media(hover:none)]:group-hover:visible')}
            dateTime={new Date(at).toISOString()}
          >
            {ago(at)}
          </time>
        )}
      </button>
      {action && (
        <button
          type="button"
          onClick={() => onFollowUp([e.lead.id])}
          aria-label={'Follow up with ' + e.lead.fullName}
          title="Follow up"
          className="absolute right-3.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-2 transition-all duration-150 ease-out hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
        >
          <PenSquare className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function EventRow({ e, onOpen }: { e: ActivityEntry; onOpen: (e: ActivityEntry) => void }) {
  const inner = (
    <>
      <span
        className={cn('flex size-7 shrink-0 items-center justify-center [&>svg]:size-3.5 [&>svg]:stroke-[1.5]', e.kind === 'bounce' || e.kind === 'failed' ? 'text-danger' : 'text-ink-3')}
        aria-hidden="true"
      >
        {ICON[e.kind]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui text-ink-2" title={e.title}>
          {e.title}
          {e.count && e.count > 1 ? <span className="tabular-nums text-ink-3"> ({e.count}×)</span> : null}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
          <EventBadge tone={EVENT_BADGE[e.kind][0]}>{EVENT_BADGE[e.kind][1]}</EventBadge>
        {e.detail && (
          <span className="block truncate text-xs tabular-nums text-ink-3" title={e.detail}>
            {e.detail}
          </span>
        )}
        </span>
      </span>
      <time className="shrink-0 text-2xs tabular-nums text-ink-3" dateTime={new Date(e.at).toISOString()}>
        {ago(e.at)}
      </time>
    </>
  );
  return (
    <li className={rowClass}>
      {e.campaignId || e.leadId ? (
        <button type="button" onClick={() => onOpen(e)} className={mainClass}>
          {inner}
        </button>
      ) : (
        <div className={mainClass}>{inner}</div>
      )}
    </li>
  );
}
