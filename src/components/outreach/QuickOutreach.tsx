import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Send } from 'lucide-react';
import { useNavigation, useWorkspace } from '../../app/WorkspaceContext';
import { useEmailProvider } from '../../services/emailProvider';
import { useCampaignSend } from '../../services/useCampaignSend';
import { EmailTemplate, Lead } from '../../types/outreach';
import { getFiles } from '../../utils/attachmentStore';
import { isValidEmail } from '../../utils/leadHelpers';
import { personalizeEmail, stripHtml } from '../../utils/personalization';
import { isBlocked, useSuppressions } from '../../utils/suppressions';
import { cn } from '../../lib/cn';
import { EmailPreview } from '../common/EmailPreview';
import { Button } from '../ui/Button';
import { Dropdown } from '../ui/Dropdown';
import { Avatar } from '../ui/Misc';
import { ConfirmDialog, Dialog } from '../ui/Overlay';
import { useFromLine } from '../common/FromLine';
import { HumanCheck } from '../common/HumanCheck';

/**
 * Template picker, preview and send for one or more leads. Used by the modal
 * and inline in the lead drawer. Sending goes through the same routine, limits
 * and confirm setting as the composer.
 */
export function QuickComposer({
  leads,
  initialTemplateId,
  onSent,
  onBusy,
  onLeave,
}: {
  leads: Lead[];
  initialTemplateId?: string | null;
  onSent: () => void;
  /** True while sending, so the container can stay open. */
  onBusy?: (busy: boolean) => void;
  /** Called before moving to another page. */
  onLeave?: () => void;
}) {
  const { templates, settings, addToast } = useWorkspace();
  const { openComposer, navigate } = useNavigation();
  const provider = useEmailProvider();
  const from = useFromLine();
  const sendCampaign = useCampaignSend();
  const [templateId, setTemplateId] = useState(initialTemplateId ?? '');
  const [index, setIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const busy = useRef(false);

  const template = templates.find((t) => t.id === templateId) ?? null;
  const blocked = useSuppressions();
  const valid = useMemo(() => leads.filter((l) => isValidEmail(l.email) && !isBlocked(blocked, l.email)), [leads, blocked]);
  const blockedCount = leads.filter((l) => isBlocked(blocked, l.email)).length;
  const skipped = leads.length - valid.length - blockedCount;
  const lead = valid[Math.min(index, valid.length - 1)];
  const hasSignature = stripHtml(settings.defaultSignatureHtml).length > 0;
  const withSignature = Boolean(settings.includeSignatureByDefault && hasSignature);
  const preview = (t: EmailTemplate, l: Lead) =>
    personalizeEmail({ subject: t.subject, bodyHtml: t.bodyHtml, lead: l, signatureHtml: withSignature ? settings.defaultSignatureHtml : undefined });
  const gaps = useMemo(() => {
    if (!template) return { leads: 0, custom: [] as string[] };
    const all = valid.map((l) => preview(template, l)).filter((r) => r.hasMissingFields);
    return { leads: all.length, custom: [...new Set(all.flatMap((r) => r.missingCustom))] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, valid, withSignature]);
  const shown = template && lead ? preview(template, lead) : null;

  const send = async () => {
    if (busy.current || !template || valid.length === 0) return;
    busy.current = true;
    setConfirm(false);
    setError('');
    onBusy?.(true);
    setProgress({ done: 0, total: valid.length });
    try {
      // Never send without a file the template promises.
      const metas = template.attachments ?? [];
      const stored = metas.length > 0 ? await getFiles(metas) : new Map<string, File>();
      const missing = metas.filter((m) => !stored.has(m.id));
      if (missing.length > 0) throw new Error('Attachment not found: ' + missing.map((m) => m.name).join(', ') + '. Re-attach it in the template.');
      const res = await sendCampaign({
        name: template.name + ' · ' + new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        template,
        subject: template.subject,
        bodyHtml: template.bodyHtml,
        recipients: valid,
        files: metas.map((m) => stored.get(m.id)!),
        emailStyle: 'plain',
        withSignature,
        onProgress: (p) => setProgress({ done: p.completed, total: p.total }),
      });
      const verb = res.simulated ? 'Simulated' : 'Sent';
      const reason = res.records.find((r) => r.failureReason)?.failureReason;
      addToast(
        res.failedCount === 0
          ? { type: 'success', title: verb + ' to ' + (valid.length === 1 ? valid[0].fullName : valid.length + ' leads'), description: res.simulated ? 'No real email was sent' : undefined }
          : { type: 'error', title: res.failedCount + ' of ' + valid.length + ' failed to send', description: reason }
      );
      onBusy?.(false);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send. Try again.');
      onBusy?.(false);
    } finally {
      busy.current = false;
      setProgress(null);
    }
  };

  if (templates.length === 0)
    return (
      <div className="py-4 text-center">
        <p className="text-ui text-ink-2">Create a template to send quick emails.</p>
        <Button
          size="sm"
          className="mt-3"
          onClick={() => {
            onLeave?.();
            navigate('templates', { createTemplate: true });
          }}
        >
          New template
        </Button>
      </div>
    );

  return (
    <div>
      <label className="text-xs font-medium text-ink-2">Template</label>
      <div className="mt-1.5">
        <Dropdown
          label="Template"
          value={templateId}
          options={[...(template ? [] : [{ value: '', label: 'Select a template' }]), ...templates.map((t) => ({ value: t.id, label: t.name }))]}
          onChange={setTemplateId}
        />
      </div>

      {blockedCount > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          {blockedCount === 1 ? '1 lead is' : blockedCount + ' leads are'} on your do-not-contact list and will be skipped.
        </p>
      )}
      {skipped > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          {skipped === 1 ? '1 lead has' : skipped + ' leads have'} no valid email and will be skipped.
        </p>
      )}

      {shown && lead && (
        <div className="mt-3">
          {valid.length > 1 && (
            <div className="mb-1 flex items-center justify-between text-xs tabular-nums text-ink-3">
              Preview {Math.min(index, valid.length - 1) + 1} of {valid.length}
              <span className="flex">
                <button type="button" aria-label="Previous recipient" disabled={index === 0} onClick={() => setIndex(index - 1)} className="rounded p-1.5 hover:bg-subtle disabled:opacity-40">
                  <ChevronLeft className="size-4" strokeWidth={1.5} />
                </button>
                <button type="button" aria-label="Next recipient" disabled={index >= valid.length - 1} onClick={() => setIndex(index + 1)} className="rounded p-1.5 hover:bg-subtle disabled:opacity-40">
                  <ChevronRight className="size-4" strokeWidth={1.5} />
                </button>
              </span>
            </div>
          )}
          <div className="max-h-72 overflow-y-auto rounded-lg bg-subtle/60 scrollbar-thin">
            <EmailPreview
              fromName={from.fromName}
              fromEmail={from.fromEmail}
              toName={lead.fullName}
              toEmail={lead.email}
              subjectHtml={shown.previewSubjectHtml}
              bodyHtml={shown.previewBodyHtml}
              highlight
              attachments={template?.attachments}
              emailStyle={template?.style ?? 'plain'}
            />
          </div>
          <div className="mt-2">
            <HumanCheck subject={template!.subject} bodyHtml={template!.bodyHtml} attachments={template!.attachments?.length ?? 0} />
          </div>
          {gaps.leads > 0 && (
            <p className="mt-2 text-xs text-warning">
              {gaps.leads === 1 ? '1 recipient is' : gaps.leads + ' recipients are'} missing details.
              {gaps.custom.length > 0 ? ' Blank: ' + gaps.custom.map((k) => '{{' + k + '}}').join(', ') + '.' : ' Generic wording will be used.'}
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-xs text-danger">
          {error}
        </p>
      )}
      <div className="mt-4 flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          disabled={Boolean(progress)}
          onClick={() => {
            onLeave?.();
            openComposer({ leadIds: leads.map((l) => l.id), templateId: templateId || null });
          }}
        >
          Edit in composer
        </Button>
        <Button
          variant="primary"
          leadingIcon={<Send strokeWidth={1.5} />}
          loading={Boolean(progress)}
          disabled={!template || valid.length === 0}
          onClick={() => (settings.confirmBeforeBulkSend ? setConfirm(true) : void send())}
        >
          {progress ? progress.done + ' of ' + progress.total : (provider.isSimulated ? 'Simulate send' : 'Send') + (valid.length > 1 ? ' to ' + valid.length : '')}
        </Button>
      </div>

      <ConfirmDialog
        open={confirm}
        title={'Send to ' + (valid.length === 1 ? valid[0].fullName : valid.length + ' leads') + '?'}
        description={provider.isSimulated ? 'This is a simulation. No real email will be sent.' : 'Sends through ' + provider.providerName + '. Sent email can’t be recalled.'}
        confirmLabel={provider.isSimulated ? 'Simulate' : 'Send'}
        onConfirm={() => void send()}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}

const MAX = 30;

export function QuickOutreachModal() {
  const { quickRequest, closeQuick } = useNavigation();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={Boolean(quickRequest)} onClose={() => !busy && closeQuick()} title="Quick Outreach" size="md" hideClose={busy}>
      {quickRequest && <ModalBody key={quickRequest.key} setBusy={setBusy} />}
    </Dialog>
  );
}

function ModalBody({ setBusy }: { setBusy: (b: boolean) => void }) {
  const { leads } = useWorkspace();
  const { quickRequest, closeQuick, setSelectedLeadIds, navigate } = useNavigation();
  const [ids, setIds] = useState<string[]>(quickRequest!.leadIds);
  const [picking, setPicking] = useState(quickRequest!.leadIds.length === 0);
  const [query, setQuery] = useState('');
  useEffect(() => () => setBusy(false), [setBusy]);

  const chosen = ids.map((id) => leads.find((l) => l.id === id)).filter((l): l is Lead => Boolean(l));
  const q = query.trim().toLowerCase();
  const found = leads.filter((l) => !q || [l.fullName, l.company, l.email].some((v) => v?.toLowerCase().includes(q)));

  if (leads.length === 0)
    return (
      <div className="py-6 text-center">
        <p className="text-ui text-ink-2">Add a lead to start outreach.</p>
        <Button
          size="sm"
          className="mt-3"
          onClick={() => {
            closeQuick();
            navigate('leads', { addLead: true });
          }}
        >
          Add lead
        </Button>
      </div>
    );

  if (picking)
    return (
      <div>
        <input
          data-autofocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !found[0]) return;
            setIds([...new Set([...ids, found[0].id])]);
            setPicking(false);
          }}
          placeholder="Search leads"
          aria-label="Search leads"
          className="h-9 w-full rounded-lg bg-subtle px-3 text-ui text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/40"
        />
        <ul className="mt-2 max-h-72 overflow-y-auto scrollbar-thin">
          {found.slice(0, MAX).map((l) => {
            const on = ids.includes(l.id);
            return (
              <li key={l.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setIds(on ? ids.filter((x) => x !== l.id) : [...ids, l.id])}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent', on ? 'bg-subtle' : 'hover:bg-subtle/60')}
                >
                  <Avatar name={l.fullName} status={l.status} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ui text-ink">{l.fullName}</span>
                    <span className="block truncate text-xs text-ink-3">{[l.company, l.email].filter(Boolean).join(' · ')}</span>
                  </span>
                  {on && <span className="text-xs font-medium text-ink-2">Selected</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {found.length === 0 && <p className="px-2 py-3 text-ui text-ink-3">No matching leads</p>}
        {found.length > MAX && <p className="px-2 pt-1 text-xs tabular-nums text-ink-3">{found.length - MAX} more. Keep typing to narrow.</p>}
        <div className="mt-4 flex justify-end">
          <Button variant="primary" disabled={ids.length === 0} onClick={() => setPicking(false)}>
            {ids.length > 1 ? 'Continue with ' + ids.length : 'Continue'}
          </Button>
        </div>
      </div>
    );

  return (
    <div>
      <div className="mb-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-ink-2">
            To <span className="tabular-nums text-ink-3">{chosen.length}</span>
          </span>
          <button type="button" onClick={() => setPicking(true)} className="text-xs font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline">
            Change
          </button>
        </div>
        <ul className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
          {chosen.map((l) => (
            <li key={l.id} className="max-w-full truncate rounded-full bg-subtle px-2.5 py-1 text-xs text-ink-2" title={l.fullName}>
              {chosen.length === 1 ? l.fullName + ' · ' : ''}
              {l.email || l.fullName + ' (no email)'}
            </li>
          ))}
        </ul>
      </div>
      <QuickComposer
        leads={chosen}
        initialTemplateId={quickRequest!.templateId}
        onBusy={setBusy}
        onLeave={closeQuick}
        onSent={() => {
          setSelectedLeadIds([]);
          closeQuick();
        }}
      />
    </div>
  );
}
