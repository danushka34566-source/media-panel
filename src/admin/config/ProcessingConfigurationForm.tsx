'use client';

import { useState, useTransition } from 'react';
import { Settings2, SlidersHorizontal } from 'lucide-react';
import { ProcessingSettings, PROCESSING_NUMBER_LIMITS } from '@/processing/settings-schema';
import { saveProcessingSettingsAction } from '@/processing/settings-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';

type Connections = { orchestratorBaseUrl?: string, hasOrchestratorSecret: boolean,
  hasProcessorSecret: boolean, usingEnvironmentFallback: boolean };
type Editor = 'orchestrator-setup' | 'orchestrator-advanced' | 'processor-setup' | 'processor-advanced';
const numberLabels: Record<keyof typeof PROCESSING_NUMBER_LIMITS, string> = {
  registerBatchSize: 'Registration batch size', maxRegisterPasses: 'Registration passes per scan',
  registrationMaxAttempts: 'Maximum registration attempts', staleProcessingMinutes: 'Processing recovery lease (minutes)',
  staleRegistrationMinutes: 'Registration recovery lease (minutes)', registrationHistoryDays: 'Registration history (days)',
  processorPollIntervalMs: 'Active polling interval (ms)', processorIdleIntervalMs: 'Idle polling interval (ms)',
  processorHeartbeatIntervalMs: 'Heartbeat interval (ms)', processorClaimLimit: 'Jobs per processor',
};
const workerNumbers = Object.keys(PROCESSING_NUMBER_LIMITS).filter(key => !key.startsWith('processor')) as (keyof typeof PROCESSING_NUMBER_LIMITS)[];
const processorNumbers = Object.keys(PROCESSING_NUMBER_LIMITS).filter(key => key.startsWith('processor')) as (keyof typeof PROCESSING_NUMBER_LIMITS)[];

export default function ProcessingConfigurationForm({ settings: initial, connectionSettings }: {
  settings: ProcessingSettings, connectionSettings?: Connections
}) {
  const [settings, setSettings] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [connections, setConnections] = useState(connectionSettings);
  const [editor, setEditor] = useState<Editor>();
  const [url, setUrl] = useState(connectionSettings?.orchestratorBaseUrl ?? '');
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const open = (next: Editor) => {
    setDraft({ ...settings }); setUrl(connections?.orchestratorBaseUrl ?? ''); setKey(''); setError(''); setEditor(next);
  };
  const save = (next: ProcessingSettings, connectionUpdates?: Record<string, string>) => {
    setError(''); setMessage('');
    startTransition(async () => {
      const data = new FormData();
      data.set('expectedSettings', JSON.stringify(settings));
      Object.entries(next).forEach(([name, value]) => {
        if (typeof value === 'number' || value === true) { data.set(name, String(value)); }
      });
      Object.entries(connectionUpdates ?? {}).forEach(([name, value]) => data.set(name, value));
      try {
        const result = await saveProcessingSettingsAction({}, data);
        if (result.error) { setError(result.error); return; }
        setSettings(next); setEditor(undefined); setKey(''); setMessage('Configuration saved');
        setConnections(current => ({ ...current, usingEnvironmentFallback: current?.usingEnvironmentFallback ?? false,
          hasOrchestratorSecret: current?.hasOrchestratorSecret || Boolean(connectionUpdates?.orchestratorSharedSecret),
          hasProcessorSecret: current?.hasProcessorSecret || Boolean(connectionUpdates?.processorSharedSecret),
          orchestratorBaseUrl: connectionUpdates?.orchestratorBaseUrl ?? current?.orchestratorBaseUrl }));
      } catch { setError('Could not save configuration. Try again.'); }
    });
  };
  const toggle = (name: keyof ProcessingSettings, label: string, description: string) =>
    <Field orientation="horizontal" className="justify-between gap-4">
      <div className="flex flex-col gap-1"><FieldLabel htmlFor={name}>{label}</FieldLabel>
        <p className="text-sm text-muted-foreground">{description}</p></div>
      <Switch id={name} checked={Boolean(draft[name])} disabled={pending}
        onCheckedChange={checked => setDraft(current => ({ ...current, [name]: checked,
          ...(name === 'processorRegistrationEnabled' && !checked ? { processorOnlyRegistration: false } : {}) }))} />
    </Field>;
  const processor = editor?.startsWith('processor');
  const advanced = editor?.endsWith('advanced');
  return <div className="flex flex-col gap-4">
    <section className="rounded-xl border border-border p-4 flex flex-col gap-4">
      <Field orientation="horizontal" className="justify-between gap-4">
        <div className="flex flex-col gap-1"><FieldLabel htmlFor="separate-worker">Separate backend orchestrator</FieldLabel>
          <p className="text-sm text-muted-foreground">{settings.separateWorkerEnabled
            ? 'A separate worker coordinates scanning, registration and recovery.'
            : 'This panel coordinates scanning, registration and recovery.'}</p></div>
        <Switch id="separate-worker" checked={settings.separateWorkerEnabled} disabled={pending}
          onCheckedChange={enabled => save({ ...settings, separateWorkerEnabled: enabled })} />
      </Field>
      {settings.separateWorkerEnabled && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => open('orchestrator-setup')}>
          <Settings2 data-icon="inline-start" />{connections?.hasOrchestratorSecret && connections.orchestratorBaseUrl ? 'Edit setup' : 'Set up'}</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => open('orchestrator-advanced')}>
          <SlidersHorizontal data-icon="inline-start" />Advanced</Button>
      </div>}
    </section>
    <section className="rounded-xl border border-border p-4 flex flex-col gap-4">
      <Field orientation="horizontal" className="justify-between gap-4">
        <div className="flex flex-col gap-1"><FieldLabel htmlFor="backend-processor">Backend processor</FieldLabel>
          <p className="text-sm text-muted-foreground">{settings.videoProcessingEnabled
            ? 'Dedicated processors can claim video jobs.' : 'Video jobs remain queued until processing is enabled.'}</p></div>
        <Switch id="backend-processor" checked={settings.videoProcessingEnabled} disabled={pending}
          onCheckedChange={enabled => save({ ...settings, videoProcessingEnabled: enabled,
            ...(!enabled ? { processorRegistrationEnabled: false, processorOnlyRegistration: false } : {}) })} />
      </Field>
      {settings.videoProcessingEnabled && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => open('processor-setup')}>
          <Settings2 data-icon="inline-start" />{connections?.hasProcessorSecret ? 'Edit setup' : 'Set up'}</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => open('processor-advanced')}>
          <SlidersHorizontal data-icon="inline-start" />Advanced</Button>
      </div>}
    </section>
    {!editor && <p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
      {pending ? 'Saving…' : error || message}</p>}
    <Dialog open={Boolean(editor)} onOpenChange={open => { if (!open && !pending) { setEditor(undefined); setKey(''); } }}>
      <DialogContent className="sm:max-w-lg max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{processor ? 'Backend processor' : 'Backend orchestrator'} {advanced ? 'advanced settings' : 'setup'}</DialogTitle>
          <DialogDescription>{advanced ? 'Changes apply to the active processing service.'
            : 'Secrets stay masked. Leave a key blank to keep its current value.'}</DialogDescription></DialogHeader>
        <form className="flex flex-col gap-5" onSubmit={event => {
          event.preventDefault();
          save(draft, advanced ? undefined : processor ? { processorSharedSecret: key }
            : { orchestratorBaseUrl: url, orchestratorSharedSecret: key });
        }}>
          <FieldGroup>
            {!advanced && <>
              {!processor && <Field><FieldLabel htmlFor="orchestrator-url">Worker URL</FieldLabel>
                <Input id="orchestrator-url" type="url" required disabled={pending} value={url}
                  onChange={event => setUrl(event.target.value)} placeholder="https://worker.example.com" /></Field>}
              <Field><FieldLabel htmlFor="processing-key">{processor ? 'Processor key' : 'Panel key'}</FieldLabel>
                <Input id="processing-key" type="password" value={key} disabled={pending} autoComplete="new-password"
                  required={processor ? !connections?.hasProcessorSecret : !connections?.hasOrchestratorSecret}
                  placeholder={(processor ? connections?.hasProcessorSecret : connections?.hasOrchestratorSecret) ? 'Configured - leave blank to keep' : 'Enter shared key'}
                  onChange={event => setKey(event.target.value)} /></Field>
            </>}
            {advanced && <>
              {processor ? <>
                {toggle('processorRegistrationEnabled', 'Processor registration', 'Allow processors to register their assigned uploads.')}
                {draft.processorRegistrationEnabled && toggle('processorOnlyRegistration', 'Processor-only registration', 'Only connected processors register new uploads.')}
              </> : <>
                {toggle('orchestratorEnabled', 'Background coordination', 'Allow registration, recovery and processing coordination.')}
                {toggle('registrationEnabled', 'Storage scanning and registration', 'Detect and register newly uploaded files.')}
              </>}
              {(processor ? processorNumbers : workerNumbers).map(name => <Field key={name}>
                <FieldLabel htmlFor={name}>{numberLabels[name]}</FieldLabel>
                <Input id={name} type="number" required min={PROCESSING_NUMBER_LIMITS[name][0]} max={PROCESSING_NUMBER_LIMITS[name][1]}
                  disabled={pending} value={draft[name]} onChange={event => setDraft(current => ({ ...current, [name]: Number(event.target.value) }))} />
              </Field>)}
            </>}
          </FieldGroup>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => { setEditor(undefined); setKey(''); }}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? 'Saving...' : 'Save changes'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
