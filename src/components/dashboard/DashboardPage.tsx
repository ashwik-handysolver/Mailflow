import { useCallback, useEffect, useMemo, useState } from 'react';
import { Campaign } from '../../types/outreach';
import { useNavigation, useWorkspace } from '../../app/WorkspaceContext';
import { formatRelativeTime, formatShortDate, toLocalIsoDate } from '../../utils/analytics';
import { dueFollowUps, FOLLOW_UP_AFTER_DAYS } from '../../utils/followUps';
import { useDeliveryEvents, useDeliveryEventsStatus, refreshDeliveryEvents } from '../../utils/deliveryEvents';
import { listMailboxes, SendingMailbox } from '../../utils/mailboxes';
import { buildActivity, defaultRangeDays, rankLeads } from '../../utils/dashboardData';
import { supabase } from '../../lib/supabase';
import { cn } from '../../lib/cn';
import {
  buildFacts,
  campaignRows,
  dailySeries,
  DateRange,
  EmailFact,
  endOfDay,
  inRange,
  pct,
  presetRange,
  RangePreset,
  startOfDay,
  summarize,
} from '../../utils/outreachAnalytics';
import { PageContainer, PageHeader } from '../layout/PageHeader';
import { Mail, Plus } from 'lucide-react';
import { Button } from '../ui/Button';
import { CardAction } from '../ui/Card';
import { isBlocked, useSuppressions } from '../../utils/suppressions';
import { QuickLaunch } from './QuickLaunch';
import { CampaignsTable } from './CampaignsTable';
import { DateRangeControl } from './DateRangeControl';
import { RecordRow, RecordsDrawer, RecordsView } from './RecordsDrawer';
import { FunnelHero, FunnelStage } from './FunnelHero';
import { BOUNCE_LIMIT } from './OutreachChart';
import { EngagementStream } from './EngagementStream';
import {
  ActionQueue,
  ActItem,
  DeliverabilityPanel,
  HealthRow,
  InlineError,
  LiveBadge,
  LiveState,
  Severity,
  SkeletonRows,
} from './DashboardModules';

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1, task: 2 };
const INTERESTED_NUDGE_DAYS = 3;
const ACTIVITY_LIMIT = 8;

interface Unsubscribe {
  email: string;
  reason: string;
  created_at: string;
}

const shortRange = (r: DateRange) =>
  `${r.from.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${r.to.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })}`;

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** First name for the greeting. A raw username ("ashwik54") is tidied for display; the saved name is untouched. */
function greetingName(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? '';
  const clean = first.replace(/[\d._-]+$/, '') || first;
  return clean ? clean[0].toUpperCase() + clean.slice(1) : 'there';
}

/* ---------- Range in the URL (#/dashboard?range=30), so a view can be shared or bookmarked ---------- */

/** Null when the URL names no range, so the dashboard picks one from the data. */
function readRangeFromUrl(): { preset: RangePreset; range: DateRange } | null {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const r = q.get('range');
  if (r === '7' || r === '30' || r === '90') return { preset: Number(r) as RangePreset, range: presetRange(Number(r)) };
  const from = q.get('from');
  const to = q.get('to');
  if (from && to) {
    const f = new Date(`${from}T00:00:00`);
    const t = new Date(`${to}T00:00:00`);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime()) && f <= t)
      return { preset: 'custom', range: { from: startOfDay(f), to: endOfDay(t) } };
  }
  return null;
}

function writeRangeToUrl(preset: RangePreset, range: DateRange) {
  // Only while the dashboard is the current route; never overwrite a navigation to another page.
  if (!window.location.hash.startsWith('#/dashboard') && window.location.hash !== '' && window.location.hash !== '#/') return;
  const q = new URLSearchParams();
  if (preset === 'custom') {
    q.set('from', toLocalIsoDate(range.from));
    q.set('to', toLocalIsoDate(range.to));
  } else q.set('range', String(preset));
  // replaceState doesn't fire hashchange, so routing is unaffected.
  window.history.replaceState(null, '', `#/dashboard?${q.toString()}`);
}

export function DashboardPage() {
  const { leads, templates, campaigns, settings } = useWorkspace();
  const { navigate, openComposer, openQuick } = useNavigation();
  const events = useDeliveryEvents();
  const eventsStatus = useDeliveryEventsStatus();

  const facts = useMemo(() => buildFacts(campaigns, events), [campaigns, events]);
  const [chosen, setView] = useState(readRangeFromUrl);
  const autoDays = useMemo(() => defaultRangeDays(facts.map((f) => f.sentAt)), [facts]);
  const autoRange = useMemo(() => ({ preset: autoDays as RangePreset, range: presetRange(autoDays) }), [autoDays]);
  const { preset, range } = chosen ?? autoRange;
  // Only a range the user picked goes in the URL; the automatic one stays automatic.
  useEffect(() => {
    if (chosen) writeRangeToUrl(chosen.preset, chosen.range);
  }, [chosen]);

  const [records, setRecords] = useState<RecordsView | null>(null);

  // ----- Server-side context (signed-in only), each with its own loading/error state -----
  const [mailboxes, setMailboxes] = useState<SendingMailbox[] | null>(supabase ? null : []);
  const [mailboxError, setMailboxError] = useState(false);
  const loadMailboxes = useCallback(() => {
    if (!supabase) return;
    setMailboxError(false);
    setMailboxes(null);
    listMailboxes().then(setMailboxes, () => setMailboxError(true));
  }, []);
  const [unsubscribes, setUnsubscribes] = useState<Unsubscribe[] | null>(supabase ? null : []);
  const [unsubError, setUnsubError] = useState(false);
  const loadUnsubscribes = useCallback(() => {
    if (!supabase) return;
    setUnsubError(false);
    setUnsubscribes(null);
    supabase
      .from('suppressions')
      .select('email, reason, created_at')
      .in('reason', ['unsubscribed', 'replied unsubscribe'])
      .then(({ data, error }) => (error ? setUnsubError(true) : setUnsubscribes((data ?? []) as Unsubscribe[])));
  }, []);
  useEffect(() => {
    loadMailboxes();
    loadUnsubscribes();
  }, [loadMailboxes, loadUnsubscribes]);

  // ----- Data (real sends only; simulated sends never count) -----
  const current = useMemo(() => facts.filter((f) => inRange(f.sentAt, range)), [facts, range]);
  const cur = useMemo(() => summarize(current), [current]);
  const series = useMemo(() => dailySeries(facts, range), [facts, range]);
  const rows = useMemo(
    () => campaignRows(campaigns.filter((c) => inRange(new Date(c.sentAt).getTime(), range)), facts),
    [campaigns, facts, range]
  );
  const engaged = useMemo(() => rankLeads(leads, current), [leads, current]);
  const unsubsInRange = (unsubscribes ?? []).filter((u) => inRange(new Date(u.created_at).getTime(), range));
  const activity = useMemo(
    () => buildActivity({ campaigns, facts, events, unsubscribes: unsubscribes ?? [], leads, range }).slice(0, ACTIVITY_LIMIT),
    [campaigns, facts, events, unsubscribes, leads, range]
  );
  const weekStart = presetRange(7).from.getTime();
  const allInLastWeek = preset !== 7 && current.length > 0 && current.every((f) => f.sentAt >= weekStart);

  // Most-sent templates first; unused ones keep their order behind them.
  const topTemplates = useMemo(() => {
    const uses = new Map<string, number>();
    for (const c of campaigns) if (c.status !== 'Simulated') uses.set(c.templateId, (uses.get(c.templateId) ?? 0) + c.sentCount);
    return [...templates].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0)).slice(0, 4);
  }, [campaigns, templates]);
  /** Same template and recipients, minus bounced addresses. Opens for review; sends nothing. */
  const duplicate = (c: Campaign) => {
    if (!templates.some((t) => t.id === c.templateId)) return undefined;
    return () => {
      const bad = new Set(facts.filter((f) => f.outcome === 'hard_bounce').map((f) => f.leadId));
      openComposer({ leadIds: [...new Set(c.recipientRecords.map((r) => r.leadId))].filter((id) => !bad.has(id)), templateId: c.templateId });
    };
  };

  // ----- Drill-downs: every number opens the records behind it -----
  const openLead = (id: string) => {
    setRecords(null);
    navigate('leads', { openLeadId: id });
  };
  const emailLeads = (ids: string[]) => {
    setRecords(null);
    openComposer({ leadIds: ids });
  };
  const factRow = (f: EmailFact): RecordRow => ({
    id: `${f.campaignId}-${f.leadId}`,
    primary: f.leadName,
    secondary: `${f.leadEmail} · ${f.campaignName}`,
    meta: formatShortDate(new Date(f.sentAt).toISOString()),
    note: f.reason,
    noteTone: 'danger',
    onSelect: leads.some((l) => l.id === f.leadId) ? () => openLead(f.leadId) : undefined,
  });
  const showFacts = (title: string, fs: EmailFact[]) => setRecords({ title, rows: fs.map(factRow) });
  const byOutcome = (...o: EmailFact['outcome'][]) => current.filter((f) => o.includes(f.outcome));
  const showLeads = (title: string, ids: string[], meta: (id: string) => string | undefined) =>
    setRecords({
      title,
      rows: ids.map((id) => {
        const l = leads.find((x) => x.id === id)!;
        return {
          id,
          primary: l.fullName,
          secondary: [l.company, l.status].filter(Boolean).join(' · '),
          meta: meta(id),
          onSelect: () => openLead(id),
        };
      }),
      action: { label: `Email all ${ids.length}`, onClick: () => emailLeads(ids) },
    });
  const openStage = (stage: FunnelStage) => {
    if (stage === 'sent') showFacts('Sent', byOutcome('delivered', 'hard_bounce', 'soft_bounce'));
    else if (stage === 'delivered') showFacts('Delivered', byOutcome('delivered'));
    else if (stage === 'opened') showFacts('Opened', current.filter((f) => f.opened));
    else if (stage === 'bounced') showFacts('Bounced', byOutcome('hard_bounce', 'soft_bounce'));
    else showFacts('Failed to send', byOutcome('failed'));
  };
  const openCampaignById = (id: string) => {
    navigate('campaigns', { openCampaignId: id });
  };

  // ----- Act now: ordered by severity, each with why and one direct action -----
  // People who can't be emailed are never a to-do.
  const blocked = useSuppressions();
  const reachable = useMemo(() => leads.filter((l) => !isBlocked(blocked, l.email)), [leads, blocked]);
  const followUps = useMemo(() => dueFollowUps(reachable), [reachable]);
  const neverContacted = useMemo(() => reachable.filter((l) => l.status === 'New' && !l.lastContacted), [reachable]);
  const interestedWaiting = useMemo(() => {
    const overdue = new Set(followUps.map((l) => l.id));
    const cutoff = Date.now() - INTERESTED_NUDGE_DAYS * 86_400_000;
    return reachable.filter((l) => l.status === 'Interested' && !overdue.has(l.id) && l.lastContacted && new Date(l.lastContacted).getTime() < cutoff);
  }, [reachable, followUps]);
  const lastContact = (id: string) => {
    const l = leads.find((x) => x.id === id);
    return l?.lastContacted ? formatRelativeTime(l.lastContacted) : 'Never';
  };

  const act: ActItem[] = [];
  const broken = (mailboxes ?? []).filter((m) => m.status !== 'active');
  if (broken.length > 0)
    act.push({
      id: 'mailbox',
      severity: 'critical',
      title: broken.length === 1 ? 'Sending mailbox stopped' : `${broken.length} sending mailboxes stopped`,
      why: broken[0].last_error ?? `${broken[0].email} is paused`,
      count: broken.length,
      onOpen: () => navigate('settings'),
      openLabel: 'Open sending settings',
    });
  const badCampaigns = rows.filter((r) => !r.simulated && r.bounceRate !== null && r.bounceRate >= 5 && r.summary.sent >= 5);
  if (badCampaigns.length > 0)
    act.push({
      id: 'bounce',
      severity: 'critical',
      title: 'High bounce rate',
      why: 'Over 5% bounced; hurts sender reputation',
      count: badCampaigns.length,
      openLabel: `Review ${badCampaigns.length} ${badCampaigns.length === 1 ? 'campaign' : 'campaigns'}`,
      onOpen: () =>
        setRecords({
          title: 'Campaigns over 5% bounce rate',
          rows: badCampaigns.map((r) => ({
            id: r.campaign.id,
            primary: r.campaign.name,
            secondary: `${r.summary.hardBounces + r.summary.softBounces} of ${r.summary.sent} bounced`,
            meta: `${r.bounceRate!.toFixed(1)}%`,
            onSelect: () => {
              setRecords(null);
              navigate('campaigns', { openCampaignId: r.campaign.id });
            },
          })),
        }),
    });
  const invalid = byOutcome('hard_bounce');
  if (invalid.length > 0)
    act.push({
      id: 'invalid',
      severity: 'warning',
      title: 'Invalid email addresses',
      why: 'Blocked from future sends',
      count: invalid.length,
      openLabel: `Review ${invalid.length} bounced ${invalid.length === 1 ? 'lead' : 'leads'}`,
      onOpen: () => showFacts('Invalid email addresses', invalid),
    });
  const failed = byOutcome('failed');
  if (failed.length > 0)
    act.push({
      id: 'failed',
      severity: 'warning',
      title: 'Failed sends',
      why: 'Rejected by the mail server',
      count: failed.length,
      openLabel: `Review ${failed.length} failed ${failed.length === 1 ? 'send' : 'sends'}`,
      onOpen: () => showFacts('Failed to send', failed),
    });
  if (followUps.length > 0)
    act.push({
      id: 'followups',
      severity: 'task',
      title: 'Follow-ups due',
      why: `No contact in ${FOLLOW_UP_AFTER_DAYS}+ days`,
      count: followUps.length,
      openLabel: 'View leads',
      onOpen: () => showLeads('Follow-ups due', followUps.map((l) => l.id), lastContact),
      action: { label: `Email ${followUps.length === 1 ? 'them' : `all ${followUps.length}`}`, onClick: () => emailLeads(followUps.map((l) => l.id)) },
    });
  if (interestedWaiting.length > 0)
    act.push({
      id: 'interested',
      severity: 'task',
      title: 'Interested leads waiting',
      why: `Last contacted ${INTERESTED_NUDGE_DAYS}+ days ago`,
      count: interestedWaiting.length,
      openLabel: 'View leads',
      onOpen: () => showLeads('Interested leads waiting', interestedWaiting.map((l) => l.id), lastContact),
      action: { label: 'Email them', onClick: () => emailLeads(interestedWaiting.map((l) => l.id)) },
    });
  if (neverContacted.length > 0)
    act.push({
      id: 'never',
      severity: 'task',
      title: 'Never contacted',
      count: neverContacted.length,
      openLabel: 'View leads',
      onOpen: () => showLeads('Never contacted', neverContacted.map((l) => l.id), (id) => `Added ${formatShortDate(leads.find((l) => l.id === id)!.createdAt)}`),
      action: { label: 'Start a campaign', onClick: () => emailLeads(neverContacted.map((l) => l.id)) },
    });
  act.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const issues = act.filter((a) => a.severity !== 'task');
  const tasks = act.filter((a) => a.severity === 'task' && a.id !== 'followups');

  // ----- Sending health -----
  const active = (mailboxes ?? []).filter((m) => m.status === 'active');
  const sentToday = active.reduce((n, m) => n + m.sentToday, 0);
  const limit = active.reduce((n, m) => n + m.daily_limit, 0);
  const hardRate = pct(cur.hardBounces, cur.sent);
  const lastCheck = active
    .map((m) => m.last_bounce_check_at)
    .filter((t): t is string => Boolean(t))
    .sort()
    .pop();
  const checkError = active.find((m) => m.last_bounce_check_error)?.last_bounce_check_error;
  const healthRows: HealthRow[] = !supabase
    ? [
        { label: 'Open tracking', value: settings.openTrackingEnabled ? 'On' : 'Off', tone: 'muted' },
      ]
    : [
        {
          label: 'Unsubscribes',
          value: unsubError ? 'Couldn\'t load' : unsubscribes === null ? '…' : String(unsubsInRange.length),
          tone: unsubError ? 'bad' : 'ok',
          action: unsubError ? { label: 'Retry', onClick: loadUnsubscribes } : undefined,
        },
        {
          label: 'Bounce checks',
          value: checkError ? 'Inbox unreadable' : lastCheck ? formatRelativeTime(lastCheck) : 'Not yet run',
          tone: checkError ? 'bad' : lastCheck ? 'ok' : 'muted',
        },
        {
          label: 'Open tracking',
          value: settings.openTrackingEnabled ? 'On' : 'Off',
          tone: settings.openTrackingEnabled ? 'ok' : 'muted',
          action: settings.openTrackingEnabled ? undefined : { label: 'Turn on', onClick: () => navigate('settings') },
        },
      ];
  const noMailbox = supabase !== null && mailboxes !== null && active.length === 0;
  const atRisk = (hardRate !== null && hardRate > BOUNCE_LIMIT) || broken.length > 0 || noMailbox || healthRows.some((r) => r.tone === 'bad');
  const mailbox = !supabase
    ? { label: 'No real email is sent', note: 'Simulation', ok: false }
    : active.length === 0
    ? { label: 'No mailbox connected', note: 'Not sending', ok: false }
    : active.length === 1
    ? { label: active[0].email, note: 'Connected', ok: true }
    : { label: `${active.length} mailboxes`, note: 'Connected', ok: true };
  const live: LiveState = !supabase
    ? 'simulation'
    : mailboxError
    ? 'unknown'
    : mailboxes === null
    ? 'loading'
    : atRisk
    ? 'attention'
    : 'active';

  // ----- Header -----
  const firstName = greetingName(settings.userName);

  return (
    <div className="min-h-full bg-canvas">
      <PageHeader
        wide
        className="mx-0! max-w-[1480px]!"
        title={`${greeting()}, ${firstName}`}
        meta={<LiveBadge state={live} />}
        description={eventsStatus === 'loading' ? 'Syncing delivery data…' : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <DateRangeControl preset={preset} range={range} onChange={(p, r) => setView({ preset: p, range: r })} />
            <Button leadingIcon={<Mail strokeWidth={1.5} />} onClick={() => openQuick()}>
              Quick Outreach
            </Button>
            <Button variant="primary" leadingIcon={<Plus strokeWidth={1.75} />} onClick={() => openComposer()}>
              New Campaign
            </Button>
          </div>
        }
      />

      <PageContainer wide className="mx-0! max-w-[1480px]! pt-5 lg:pt-6">
        {/* Reading order on every screen: volume, health, campaigns. On xl the rail sits beside both. */}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12 xl:grid-rows-[auto_1fr] xl:gap-x-6">
          <div className="min-w-0 space-y-4 xl:col-span-8">
            <FunnelHero
              cur={cur}
              series={series}
              onOpenStage={openStage}
              onEnableTracking={() => navigate('settings')}
              trackingOn={Boolean(settings.openTrackingEnabled)}
              emptyRangeLabel={shortRange(range)}
              onCompose={() => openComposer()}
              onWiderRange={preset === 90 ? undefined : () => setView({ preset: 90, range: presetRange(90) })}
              onNarrowRange={allInLastWeek ? () => setView({ preset: 7, range: presetRange(7) }) : undefined}
            />
            {eventsStatus === 'error' && (
              <InlineError message="Couldn't load bounces and opens from the server. Numbers may be out of date." onRetry={() => void refreshDeliveryEvents()} />
            )}
          </div>

          <aside aria-label="Health and engagement" className="min-w-0 space-y-4 xl:col-span-4 xl:row-span-2">
            <DeliverabilityPanel
              atRisk={atRisk}
              mailbox={mailbox}
              quota={active.length > 0 ? { sent: sentToday, limit } : undefined}
              gauge={hardRate === null ? null : { value: hardRate, hard: cur.hardBounces, sent: cur.sent, limit: BOUNCE_LIMIT }}
              issues={issues}
              rows={healthRows}
              headerAction={supabase ? <CardAction onClick={() => navigate('settings')}>Settings</CardAction> : undefined}
              fallback={
                mailboxError ? (
                  <InlineError message="Couldn't load your sending mailboxes." onRetry={loadMailboxes} />
                ) : mailboxes === null ? (
                  <SkeletonRows rows={4} />
                ) : undefined
              }
            />

            <ActionQueue
              due={followUps}
              tasks={tasks}
              onOpenLead={openLead}
              onFollowUp={(ids) => openQuick({ leadIds: ids })}
            />

            <EngagementStream
              leads={engaged}
              events={activity}
              loading={eventsStatus === 'loading' && events.length === 0 && supabase ? <SkeletonRows rows={4} height="h-9" /> : undefined}
              onOpenLead={openLead}
              onOpenEvent={(e) => (e.campaignId && !e.leadId ? openCampaignById(e.campaignId) : e.leadId ? openLead(e.leadId) : undefined)}
              onFollowUp={emailLeads}
              onFullLog={() => navigate('audit')}
              periodLabel={preset === 'custom' ? 'in this period' : `in last ${preset} days`}
            />
          </aside>

          <div className="min-w-0 space-y-4 xl:col-span-8">
            <QuickLaunch templates={topTemplates} onSend={(id) => openQuick({ templateId: id })} onNew={() => navigate('templates', { createTemplate: true })} />
            <CampaignsTable card duplicate={duplicate} rows={rows} onOpen={(c) => navigate('campaigns', { openCampaignId: c.id })} limit={5} onViewAll={() => navigate('campaigns')} />
          </div>
        </div>
      </PageContainer>

      <RecordsDrawer view={records} onClose={() => setRecords(null)} />
    </div>
  );
}
