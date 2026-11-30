import { KeyboardEvent, ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigation, useWorkspace } from '../../app/WorkspaceContext';
import { blockLabel, useSuppressions } from '../../utils/suppressions';
import { useDeliveryEvents } from '../../utils/deliveryEvents';
import { buildEmailLog, friendlyReason } from '../../utils/emailLog';
import { formatWhen } from '../campaigns/EmailList';
import { linkedinHref, variableKey } from '../../utils/leadSegments';
import { SUPPORTED_VARIABLES } from '../../utils/personalization';
import { QuickComposer } from '../outreach/QuickOutreach';
import { Avatar } from '../ui/Misc';
import { AlertTriangle, Check, Copy, ExternalLink, MailOpen, MoreHorizontal, Plus, Send, StickyNote, Trash2, UserPlus, X, Zap } from 'lucide-react';
import { Lead, LeadStatus } from '../../types/outreach';
import { isValidEmail } from '../../utils/leadHelpers';
import { formatRelativeTime } from '../../utils/analytics';
import { Drawer } from '../ui/Overlay';
import { Button, IconButton } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { Menu } from '../ui/Menu';
import { Dropdown } from '../ui/Dropdown';
import { cn } from '../../lib/cn';
import { industryOptions, STATUS_OPTIONS } from './LeadForm';

type EditableField = 'fullName' | 'email' | 'phone' | 'company' | 'roleTitle' | 'industry' | 'notes' | 'linkedinUrl' | 'customFields' | 'noteLog';

interface LeadDetailDrawerProps {
  lead: Lead | null;
  /** Open with the note field focused. */
  focusNote?: boolean;
  industries: string[];
  /** Emails used by other leads (lower-cased). */
  takenEmails: Set<string>;
  onClose: () => void;
  onUpdate: (id: string, updates: Partial<Pick<Lead, EditableField | 'status'>>) => void;
  onDelete: (lead: Lead) => void;
}

export function LeadDetailDrawer(props: LeadDetailDrawerProps) {
  const { lead, onClose } = props;
  const [busy, setBusy] = useState(false);
  return (
    <Drawer open={Boolean(lead)} onClose={() => !busy && onClose()} label={lead ? `Lead: ${lead.fullName}` : 'Lead'} width="sm">
      {lead && <DrawerBody key={lead.id} {...props} lead={lead} busy={busy} setBusy={setBusy} />}
    </Drawer>
  );
}

function DrawerBody({
  lead,
  focusNote,
  industries,
  takenEmails,
  onClose,
  onUpdate,
  onDelete,
  busy,
  setBusy,
}: LeadDetailDrawerProps & { lead: Lead; busy: boolean; setBusy: (b: boolean) => void }) {
  const [quick, setQuick] = useState(false);
  const blockReason = useSuppressions().get(lead.email.trim().toLowerCase());
  const save = (field: EditableField) => (value: string) => onUpdate(lead.id, { [field]: value });

  return (
    <>
      <div className="px-5 pb-4 pt-4">
        <div className="flex items-start gap-3">
          <Avatar name={lead.fullName} status={lead.status} size="lg" />
          <div className="min-w-0 flex-1">
            <InlineEdit
              label="Name"
              value={lead.fullName}
              onSave={save('fullName')}
              validate={(v) => (v.trim() ? null : 'Name is required.')}
              displayClassName="text-[15px] font-semibold text-ink"
              inputClassName="text-[15px] font-semibold"
            />
            <p className="truncate px-1.5 text-xs text-ink-3">{[lead.email, lead.company].filter(Boolean).join(' · ')}</p>
          </div>
          <Menu
            items={[{ label: 'Delete lead', icon: <Trash2 />, destructive: true, disabled: busy, onSelect: () => onDelete(lead) }]}
            trigger={(p) => (
              <IconButton label="More actions" size="sm" {...p}>
                <MoreHorizontal />
              </IconButton>
            )}
          />
          <IconButton label="Close" size="sm" onClick={onClose} disabled={busy}>
            <X />
          </IconButton>
        </div>
        {blockReason && (
          <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">
            {blockLabel(blockReason)}. MailFlow won't email this address. Change this in Settings under Do-not-contact list.
          </p>
        )}
        <div className="mt-4 flex items-center gap-2">
          <Button
            variant="primary"
            className="flex-1"
            aria-expanded={quick}
            disabled={busy || Boolean(blockReason)}
            leadingIcon={<Zap className="text-orange-500 dark:text-orange-600" strokeWidth={1.75} />}
            onClick={() => setQuick((v) => !v)}
          >
            Quick Outreach
          </Button>
          <div className="w-[150px]">
            <Dropdown label="Status" value={lead.status} options={STATUS_OPTIONS} onChange={(status: LeadStatus) => onUpdate(lead.id, { status })} />
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto border-t border-line scrollbar-thin">
        {quick && (
          <section aria-label="Quick Outreach" className="border-b border-line bg-subtle/40 px-5 py-4">
            <QuickComposer leads={[lead]} onBusy={setBusy} onSent={() => setQuick(false)} />
          </section>
        )}

        <ActivityFeed lead={lead} focusNote={focusNote} onNote={(noteLog) => onUpdate(lead.id, { noteLog })} />

        <section className="border-t border-line px-5 py-4">
          <h3 className="mb-1 text-xs font-medium text-ink-3">Details</h3>
          <dl>
            <FieldRow label="Email">
              <InlineEdit
                label="Email"
                type="email"
                value={lead.email}
                onSave={save('email')}
                copyable
                validate={(v) => {
                  if (!isValidEmail(v)) return 'Enter a valid email address.';
                  if (takenEmails.has(v.trim().toLowerCase())) return 'Another lead already uses this email.';
                  return null;
                }}
              />
            </FieldRow>
            <FieldRow label="Phone">
              <InlineEdit label="Phone" type="tel" value={lead.phone} onSave={save('phone')} copyable />
            </FieldRow>
            <FieldRow label="LinkedIn">
              <div className="flex items-center">
                <div className="min-w-0 flex-1">
                  <InlineEdit
                    label="LinkedIn URL"
                    value={lead.linkedinUrl ?? ''}
                    onSave={save('linkedinUrl')}
                    validate={(v) => (v === '' || linkedinHref(v) ? null : 'Enter a linkedin.com address.')}
                  />
                </div>
                {linkedinHref(lead.linkedinUrl ?? '') && (
                  <a
                    href={linkedinHref(lead.linkedinUrl ?? '')!}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open LinkedIn profile"
                    className="rounded-md p-1.5 text-ink-3 hover:bg-subtle hover:text-ink"
                  >
                    <ExternalLink className="size-3.5" strokeWidth={1.5} />
                  </a>
                )}
              </div>
            </FieldRow>
            <FieldRow label="Company">
              <InlineEdit label="Company" value={lead.company} onSave={save('company')} />
            </FieldRow>
            <FieldRow label="Job title">
              <InlineEdit label="Job title" value={lead.roleTitle ?? ''} onSave={save('roleTitle')} />
            </FieldRow>
            <FieldRow label="Industry">
              <Dropdown
                appearance="inline"
                label="Industry"
                value={lead.industry || 'Other'}
                options={industryOptions([...industries, lead.industry]).map((i) => ({ value: i }))}
                onChange={save('industry')}
              />
            </FieldRow>
            <FieldRow label="Last contacted">
              <span className="px-1.5 text-ui text-ink" title={lead.lastContacted ? new Date(lead.lastContacted).toLocaleString() : undefined}>
                {lead.lastContacted ? formatRelativeTime(lead.lastContacted) : 'Never'}
              </span>
            </FieldRow>
          </dl>
        </section>

        <CustomFields fields={lead.customFields ?? {}} onChange={(customFields) => onUpdate(lead.id, { customFields })} />

        <section className="border-t border-line px-5 py-4">
          <NoteBox value={lead.notes ?? ''} onSave={save('notes')} />
        </section>
      </div>
    </>
  );
}

/** Extra template variables for this lead. */
function CustomFields({ fields, onChange }: { fields: Record<string, string>; onChange: (f: Record<string, string>) => void }) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const key = variableKey(name);
  const problem = !name.trim()
    ? ''
    : !/^[a-z]/.test(key)
    ? 'Start the name with a letter.'
    : (SUPPORTED_VARIABLES as readonly string[]).includes(key)
    ? 'That name is built in.'
    : key in fields
    ? 'That variable already exists.'
    : '';
  const input = 'h-8 min-w-0 rounded-md bg-subtle px-2 text-ui text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/40';
  return (
    <section className="border-t border-line px-5 py-4" aria-label="Custom variables">
      <h3 className="text-xs font-medium text-ink-3">Custom variables</h3>
      <p className="mt-0.5 text-xs text-ink-3">Use {'{{name}}'} style tags in a template to fill these in.</p>
      <dl className="mt-1.5">
        {Object.entries(fields).map(([k, v]) => (
          <div key={k} className="group flex items-center gap-2">
            <dt className="w-28 shrink-0 truncate font-mono text-xs text-ink-2" title={k}>
              {k}
            </dt>
            <dd className="min-w-0 flex-1">
              <InlineEdit label={k} value={v} onSave={(next) => onChange({ ...fields, [k]: next })} />
            </dd>
            <IconButton
              label={'Remove ' + k}
              size="sm"
              onClick={() => {
                const next = { ...fields };
                delete next[k];
                onChange(next);
              }}
            >
              <X strokeWidth={1.5} />
            </IconButton>
          </div>
        ))}
      </dl>
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key || problem || !value.trim()) return;
          onChange({ ...fields, [key]: value.trim() });
          setName('');
          setValue('');
        }}
      >
        <input aria-label="Variable name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className={cn(input, 'w-28')} />
        <input aria-label="Variable value" placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} className={cn(input, 'flex-1')} />
        <Button type="submit" size="sm" disabled={!key || Boolean(problem) || !value.trim()}>
          Add
        </Button>
      </form>
      {problem && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {problem}
        </p>
      )}
    </section>
  );
}

interface FeedItem {
  id: string;
  at: number;
  icon: ReactNode;
  title: string;
  detail?: string;
  bad?: boolean;
  onOpen?: () => void;
  onRemove?: () => void;
}

/** Sends, outcomes, opens and notes for one lead, newest first. */
function ActivityFeed({ lead, focusNote, onNote }: { lead: Lead; focusNote?: boolean; onNote: (log: NonNullable<Lead['noteLog']>) => void }) {
  const { campaigns } = useWorkspace();
  const { navigate } = useNavigation();
  const events = useDeliveryEvents();
  const [text, setText] = useState('');
  const noteRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusNote) noteRef.current?.focus();
  }, [focusNote]);

  const items = useMemo(() => {
    const out: FeedItem[] = [];
    for (const r of buildEmailLog(campaigns, events)) {
      if (r.leadId !== lead.id) continue;
      const open = () => navigate('campaigns', { openCampaignId: r.campaignId });
      const problem = r.state === 'bounced' || r.state === 'failed';
      out.push({
        id: r.id,
        at: r.sentAt,
        icon: problem ? <AlertTriangle /> : <Send />,
        bad: problem,
        title:
          r.state === 'simulated' ? 'Simulated send' : r.state === 'failed' ? 'Failed to send' : r.state === 'bounced' ? 'Sent, then bounced' : 'Sent and delivered',
        detail: [r.subject || '(no subject)', problem ? friendlyReason(r.reason, r.state, r.bounceType) : r.templateName].filter(Boolean).join(' · '),
        onOpen: open,
      });
      if (r.openedAt)
        out.push({ id: r.id + '-open', at: r.openedAt, icon: <MailOpen />, title: r.openCount > 1 ? 'Opened ' + r.openCount + ' times' : 'Opened', detail: r.subject, onOpen: open });
    }
    const log = lead.noteLog ?? [];
    for (const n of log)
      out.push({ id: n.id, at: new Date(n.at).getTime(), icon: <StickyNote />, title: n.text, onRemove: () => onNote(log.filter((x) => x.id !== n.id)) });
    out.push({ id: 'added', at: new Date(lead.createdAt).getTime(), icon: <UserPlus />, title: 'Lead added' });
    return out.sort((a, b) => b.at - a.at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaigns, events, lead]);

  return (
    <section className="px-5 py-4" aria-label="Outreach activity">
      <h3 className="text-xs font-medium text-ink-3">Outreach activity</h3>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          onNote([{ id: 'note_' + Date.now(), at: new Date().toISOString(), text: t }, ...(lead.noteLog ?? [])]);
          setText('');
        }}
      >
        <input
          ref={noteRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-autofocus={focusNote ? '' : undefined}
          aria-label="Add a note"
          placeholder="Add a note"
          className="h-8 min-w-0 flex-1 rounded-md bg-subtle px-2.5 text-ui text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/40"
        />
        <Button type="submit" size="sm" className="h-8!" disabled={!text.trim()} leadingIcon={<Plus strokeWidth={1.5} />}>
          Add
        </Button>
      </form>
      <ol className="mt-3">
        {items.map((i) => (
          <li key={i.id} className="group flex items-start gap-3 py-2">
            <span className={cn('mt-0.5 shrink-0 [&>svg]:size-3.5 [&>svg]:stroke-[1.5]', i.bad ? 'text-danger' : 'text-ink-3')} aria-hidden="true">
              {i.icon}
            </span>
            <div className="min-w-0 flex-1">
              {i.onOpen ? (
                <button type="button" onClick={i.onOpen} className={cn('text-left text-ui hover:underline', i.bad ? 'text-danger' : 'text-ink')}>
                  {i.title}
                </button>
              ) : (
                <p className="text-ui text-ink [overflow-wrap:anywhere]">{i.title}</p>
              )}
              {i.detail && <p className="truncate text-xs text-ink-3" title={i.detail}>{i.detail}</p>}
            </div>
            {i.onRemove && (
              <button
                type="button"
                onClick={i.onRemove}
                aria-label="Delete note"
                className="rounded p-0.5 text-ink-3 hover:text-ink focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              >
                <X className="size-3.5" strokeWidth={1.5} />
              </button>
            )}
            <time className="shrink-0 pt-0.5 text-2xs tabular-nums text-ink-3" dateTime={new Date(i.at).toISOString()}>
              {formatWhen(i.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}

function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-3">
      <dt className="w-28 shrink-0 text-ui text-ink-3">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

interface InlineEditProps {
  label: string;
  value: string;
  onSave: (value: string) => void;
  validate?: (value: string) => string | null;
  type?: 'text' | 'email' | 'tel';
  copyable?: boolean;
  suggestions?: string[];
  displayClassName?: string;
  inputClassName?: string;
}

/** Click-to-edit value. Enter or blur saves, Escape cancels. */
function InlineEdit({
  label,
  value,
  onSave,
  validate,
  type = 'text',
  copyable,
  suggestions,
  displayClassName,
  inputClassName,
}: InlineEditProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    const next = draft.trim();
    if (next === value.trim()) {
      setEditing(false);
      setError(null);
      return;
    }
    const problem = validate?.(next) ?? null;
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    onSave(next);
    setEditing(false);
    setError(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // keep the drawer open
      setDraft(value);
      setError(null);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <div>
        <input
          ref={inputRef}
          type={type}
          aria-label={label}
          aria-invalid={Boolean(error) || undefined}
          value={draft}
          list={suggestions ? listId : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={commit}
          onKeyDown={onKeyDown}
          className={cn(
            'h-8 w-full rounded-md border bg-surface px-1.5 text-ui text-ink outline-none focus:ring-3',
            error ? 'border-danger focus:ring-danger/15' : 'border-accent focus:ring-accent/15',
            inputClassName
          )}
        />
        {suggestions && (
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
        {error && (
          <p className="mt-1 px-1.5 text-xs text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="group flex items-center gap-1">
      <button
        type="button"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
        aria-label={`Edit ${label.toLowerCase()}`}
        className={cn(
          'min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-left text-ui hover:bg-subtle',
          value ? 'text-ink' : 'text-ink-3',
          displayClassName
        )}
      >
        {value || `Add ${label.toLowerCase()}`}
      </button>
      {copyable && value && (
        <IconButton
          label={copied ? 'Copied' : `Copy ${label.toLowerCase()}`}
          size="sm"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            } catch {
              // Clipboard unavailable; nothing to do.
            }
          }}
        >
          {copied ? <Check className="text-success" /> : <Copy />}
        </IconButton>
      )}
    </div>
  );
}

/** Always-visible notes field that saves when it loses focus. */
function NoteBox({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(false);
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-medium text-ink-3">
          Notes
        </label>
        {saved && <span className="text-xs text-ink-3">Saved</span>}
      </div>
      <Textarea
        id={id}
        rows={3}
        value={draft}
        placeholder="Context from calls, meetings or research"
        onChange={(e) => {
          setDraft(e.target.value);
          setSaved(false);
        }}
        onBlur={() => {
          if (draft.trim() !== value.trim()) {
            onSave(draft.trim());
            setSaved(true);
          }
        }}
      />
    </div>
  );
}
