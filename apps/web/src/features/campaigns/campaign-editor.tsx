'use client';

import { STARTER_TEMPLATES, type CampaignDto, type SaveCampaignInput, type SendTestResult } from '@niansmail/shared';
import { CheckCircle2, ChevronRight, Hammer } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useMe } from '@/components/session/me-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { fromCondition, type UiGroup } from '@/features/leads/filter-model';
import { useLeadsWorkspace } from '@/features/leads/hooks';
import { relativeTime } from '@/features/mailboxes/format';
import { useMailboxes } from '@/features/mailboxes/hooks';
import { SequenceBuilder, type TemplateOption, type TemplatesApi, type TestApi, type TestResult } from '@/features/sequence/builder';
import { TemplateDialog } from '@/features/templates/template-dialog';
import { useTemplates } from '@/features/templates/hooks';
import { ChannelBar } from '@/features/sequence/channel-bar';
import { CHANNELS, emailChannelStatus, UNCONNECTED, type Channel } from '@/features/sequence/channels';
import { addStep, countSteps, newStep, uid, validate, type Step } from '@/features/sequence/model';
import { SendingPanel } from '@/features/sequence/sending-panel';
import { SettingsPanel } from '@/features/sequence/settings-panel';
import { defaultSettings, scheduleSummary, validateSettings, type CampaignSettings } from '@/features/sequence/settings';
import { defaultTrigger, todayIn, validateTrigger, type Trigger } from '@/features/sequence/trigger';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { MailboxPicker, TestPanel, type TestSetup } from './test-panel';
import { describeTestResult, emailStepsInOrder, senderFor, testBlockReason } from './test-send';

const TABS = [
  { id: 'sequence', label: 'Sequence', note: '' },
  { id: 'leads', label: 'Leads', note: 'Choose who receives this campaign from your lists and segments. Choosing an audience arrives with running campaigns in milestone M6.' },
  { id: 'sending', label: 'Sending', note: '' },
  { id: 'settings', label: 'Settings', note: '' },
  { id: 'activity', label: 'Activity', note: 'Every send, reply and failure for this campaign, per lead. It fills in after launch.' },
  { id: 'report', label: 'Report', note: 'Step-by-step performance, with each number labelled as provider-confirmed, tracked or estimated.' },
] as const;

const triggerFrom = (t: CampaignDto['trigger']): Trigger =>
  t ? { type: t.type, config: t.config, filter: (t.filter && typeof t.filter === 'object' ? (t.filter as UiGroup) : fromCondition(null)) } : defaultTrigger();

const errorText = (e: unknown) => {
  if (!(e instanceof ApiError)) return 'Something went wrong. Try again.';
  return Object.values(e.fields)[0] ?? e.message;
};

/**
 * Builds a campaign draft and keeps it: Save stores the sequence, schedule, trigger and chosen mailbox. Nothing runs from a
 * draft. Test emails are real messages sent through the chosen mailbox to you, with waits and conditions skipped.
 */
export function CampaignEditor({ initial }: { initial?: CampaignDto }) {
  const { user } = useMe();
  const { ws, meta } = useLeadsWorkspace();
  const { mailboxes } = useMailboxes();
  const tpl = useTemplates();
  const [saveAs, setSaveAs] = useState<{ subject: string; body: string } | null>(null);
  const [tplNotice, setTplNotice] = useState<string | null>(null);

  const [id, setId] = useState<string | null>(initial?.id ?? null);
  const [version, setVersion] = useState(initial?.version ?? 1);
  const [name, setName] = useState(initial?.name ?? 'Untitled campaign');
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('sequence');
  const [settings, setSettings] = useState<CampaignSettings>(() => (initial?.settings as CampaignSettings | null) ?? defaultSettings(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [steps, setSteps] = useState<Step[]>(() => (initial?.steps as Step[] | undefined) ?? []);
  const [trigger, setTrigger] = useState<Trigger>(() => triggerFrom(initial?.trigger ?? null));
  const [mailboxId, setMailboxId] = useState<string | null>(initial?.mailboxId ?? null);
  const [openId, setOpenId] = useState<string | null>(null);

  const snapshot = useMemo(() => JSON.stringify({ name, steps, settings, trigger, mailboxId }), [name, steps, settings, trigger, mailboxId]);
  const [saved, setSaved] = useState<{ snapshot: string; at: string | null }>({ snapshot, at: initial?.updatedAt ?? null });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = snapshot !== saved.snapshot;

  // Closing the tab with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async () => {
    setSaving(true); setSaveError(null);
    const body: Partial<SaveCampaignInput> = { name: name.trim() || 'Untitled campaign', steps: steps as unknown as SaveCampaignInput['steps'], settings, trigger: trigger as unknown as SaveCampaignInput['trigger'], mailboxId };
    try {
      const dto = id
        ? await api<CampaignDto>(`/workspaces/${ws.id}/campaigns/${id}`, { method: 'PUT', body: { ...body, version } })
        : await api<CampaignDto>(`/workspaces/${ws.id}/campaigns`, { body });
      if (!id) window.history.replaceState(null, '', `/campaigns/${dto.id}`); // the address now names the saved draft, without reloading the page
      setId(dto.id); setVersion(dto.version); setName(dto.name);
      setSaved({ snapshot: JSON.stringify({ name: dto.name, steps, settings, trigger, mailboxId }), at: dto.updatedAt });
    } catch (e) { setSaveError(errorText(e)); } finally { setSaving(false); }
  };

  // ---- test emails ----
  const sender = senderFor(mailboxes, mailboxId);
  const blockedReason = testBlockReason(mailboxes, sender);
  const [testTo, setTestTo] = useState(user.email);
  const [testLeadId, setTestLeadId] = useState('');
  const [testBusy, setTestBusy] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  const runTest = async (list: Step[]) => {
    if (!sender || blockedReason) return;
    for (const step of list) {
      setTestBusy(step.id);
      let result: TestResult;
      try {
        const r = await api<SendTestResult>(`/workspaces/${ws.id}/mailboxes/${sender.id}/send-test`, {
          body: { to: testTo, subject: step.config.subject ?? '', body: step.config.body ?? '', leadId: testLeadId || undefined },
        });
        result = describeTestResult(r);
      } catch (e) { result = { ok: false, text: errorText(e) }; }
      setTestResults((prev) => ({ ...prev, [step.id]: result }));
    }
    setTestBusy(null);
  };

  const emails = useMemo(() => emailStepsInOrder(steps), [steps]);
  const emailLabel = (step: Step, i: number) => `Email ${i + 1}${step.config.subject ? `: ${step.config.subject}` : ''}`.slice(0, 80);
  const testApi: TestApi = {
    enabled: blockedReason === '', reason: blockedReason, to: testTo, from: sender?.email ?? '', busy: testBusy, results: testResults,
    send: (step) => void runTest([step]),
  };
  const toOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { value: string; label: string }[] = [];
    const add = (value: string, label: string) => { if (!seen.has(value)) { seen.add(value); opts.push({ value, label }); } };
    add(user.email, `${user.email} (you)`);
    for (const m of meta.members) add(m.email, `${m.email} (${m.name})`);
    if (sender) add(sender.email, `${sender.email} (the sending mailbox)`);
    return opts;
  }, [user.email, meta.members, sender]);
  const testSetup: TestSetup = {
    blockedReason, sender, to: testTo, setTo: setTestTo, toOptions, leadId: testLeadId, setLeadId: setTestLeadId, busy: testBusy, results: testResults,
    emails: emails.map((s, i) => ({ id: s.id, label: emailLabel(s, i) })), sendAll: () => void runTest(emails), workspaceId: ws.id,
  };

  const templateOptions = useMemo<TemplateOption[]>(() => [
    ...(tpl.templates ?? []).map((t) => ({ id: `mine:${t.id}`, group: 'Your templates', label: t.name, subject: t.subject, body: t.body })),
    ...STARTER_TEMPLATES.map((t) => ({ id: `starter:${t.id}`, group: 'Starter library', label: t.name, subject: t.subject, body: t.body })),
  ], [tpl.templates]);
  const templatesApi: TemplatesApi = { options: templateOptions, canSave: tpl.canWrite, saveAs: (step) => setSaveAs({ subject: step.config.subject ?? '', body: step.config.body ?? '' }) };

  const channelStatus = useMemo(() => ({ email: emailChannelStatus(mailboxes) }), [mailboxes]);
  const issues = useMemo(() => validate(steps, { unconnected: UNCONNECTED }), [steps]);
  const triggerIssues = useMemo(() => validateTrigger(trigger, todayIn(settings.timezone)), [trigger, settings.timezone]);
  const toFix = issues.length + triggerIssues.length + validateSettings(settings).length;
  const stepCount = countSteps(steps);
  const current = TABS.find((t) => t.id === tab)!;

  /** Adds a step for the channel to the end of the main sequence, opens it, and shows the sequence. */
  const addChannelStep = (c: Channel) => {
    const step = newStep(CHANNELS[c].stepType, uid());
    setSteps((p) => addStep(p, { parentId: null, lane: 'main' }, p.length, step, { waitId: uid() }));
    setOpenId(step.id);
    setTab('sequence');
  };

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-sm text-ink-2">
        <Link href="/campaigns" className="hover:text-ink">Campaigns</Link>
        <ChevronRight className="size-3.5" aria-hidden />
        <span>{name || 'Untitled campaign'}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label htmlFor="campaign-name" className="sr-only">Campaign name</label>
          <Input id="campaign-name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 w-72 border-transparent text-xl font-semibold hover:border-line-strong" />
          <Badge>Draft</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {stepCount > 0 && (toFix === 0
            ? <Badge tone="ok"><CheckCircle2 className="size-3" aria-hidden />Ready to publish</Badge>
            : <Badge tone="warn">{toFix} to fix before publishing</Badge>)}
          <span className="text-ink-3">{stepCount} {stepCount === 1 ? 'step' : 'steps'}</span>
          <span className={cn('text-xs', dirty || !id ? 'text-warn' : 'text-ink-3')} role="status">
            {saving ? 'Saving…' : !id ? 'Not saved yet' : dirty ? 'Unsaved changes' : `Saved ${relativeTime(saved.at).toLowerCase()}`}
          </span>
          <Button size="sm" onClick={() => void save()} disabled={saving || (!!id && !dirty)}>{saving ? 'Saving…' : id ? 'Save' : 'Save draft'}</Button>
        </div>
      </div>
      {saveError && <p role="alert" className="mt-2 text-sm text-danger">{saveError}</p>}
      {tplNotice && <p role="status" className="mt-2 text-sm text-ok">{tplNotice}</p>}

      <ChannelBar steps={steps} onAdd={addChannelStep} status={channelStatus} />

      <div role="tablist" aria-label="Campaign sections" className="mt-4 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', tab === t.id ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="py-8">
        {/* Builder stays mounted so the draft survives tab switches. */}
        <div hidden={tab !== 'sequence'}>
          <SequenceBuilder steps={steps} setSteps={setSteps} issues={issues} openId={openId} setOpenId={setOpenId}
            schedule={{ text: scheduleSummary(settings).slice(0, 3).join(', '), onChange: () => setTab('settings'), timezone: settings.timezone }}
            trigger={{ value: trigger, onChange: setTrigger, issues: triggerIssues }} meta={meta} test={testApi} templates={templatesApi} />
        </div>
        {tab === 'sending' && (
          <SendingPanel steps={steps} status={channelStatus}
            emailExtra={<><MailboxPicker mailboxes={mailboxes} mailboxId={mailboxId} onChange={setMailboxId} sender={sender} /><TestPanel t={testSetup} /></>} />
        )}
        <div hidden={tab !== 'settings'}><SettingsPanel value={settings} onChange={setSettings} /></div>
        {tab !== 'sequence' && tab !== 'sending' && tab !== 'settings' && (
          <Card><EmptyState icon={Hammer} title={`${current.label} is not built yet`} description={current.note} /></Card>
        )}
      </div>
      {saveAs && (
        <TemplateDialog open onClose={() => setSaveAs(null)} id={null} title="Save as template" path={tpl.path}
          initial={{ name: '', category: 'Cold outreach', subject: saveAs.subject, body: saveAs.body }}
          onSaved={(t) => { setSaveAs(null); setTplNotice(`Saved "${t.name}" to your templates.`); tpl.reload(); }} />
      )}
    </>
  );
}
