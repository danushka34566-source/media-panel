'use client';
import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, LoaderCircle, RotateCcw, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import catalog from '../../configuration/catalog.cjs';
import type { PublicConfiguration } from '../../configuration/store.cjs';
import { saveConfigurationAction, checkConfigurationConnectionsAction } from './actions';

const sections = [
  ['site', 'Your panel', 'Give your library a home, name and language.'],
  ['storage', 'Storage', 'Connect Drive or Cloudflare R2. Originals stay in your storage.'],
  ['auth', 'Google sign-in', 'Allow people to continue with their Google account.'],
  ['github', 'GitHub workers', 'Connect the OAuth App used to manage GitHub processor accounts.'],
  ['email', 'Email', 'Use Resend to deliver account and verification emails.'],
  ['sms', 'SMS', 'Connect Text.lk for mobile verification.'],
  ['uploads', 'Uploads', 'Control upload naming, derivatives and multipart transfers.'],
  ['appearance', 'Appearance', 'Set the defaults for browsing your library.'],
  ['sharing', 'Sharing & analytics', 'Choose public features and optional analytics.'],
  ['advanced', 'Advanced', 'Automation access and administrator diagnostics.'],
] as const;
export type ConfigurationView = PublicConfiguration & { pendingBuild: string[] };

export default function ConfigurationEditor({ initial, wizard = false, suggestedOrigin, fieldKeys, onSaved, onBusyChange }: {
  initial: ConfigurationView; wizard?: boolean; suggestedOrigin?: string;
  fieldKeys?: string[];
  onSaved?: (configuration: ConfigurationView) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial.values);
  const [section, setSection] = useState(0);
  const [clearSecrets, setClearSecrets] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, startTransition] = useTransition();
  const [checking, setChecking] = useState(false);
  const [connections, setConnections] = useState<Record<string,string>>();
  const [id, title, description] = sections[section];
  const embedded = Boolean(fieldKeys);
  const pendingBuild = saved.pendingBuild.filter(key => !fieldKeys || fieldKeys.includes(key));
  const fields = catalog.filter(field => !field.managed && (fieldKeys ? fieldKeys.includes(field.key) : field.section === id));
  const authFields = fields.some(field => field.section === 'auth');
  const storageFields = fields.some(field => field.section === 'storage');
  useEffect(() => { onBusyChange?.(pending); }, [pending, onBusyChange]);
  const dirty = Object.keys(draft).some(key => draft[key] !== saved.values[key]) || clearSecrets.length > 0;
  const change = (key: string, value: string) => { setDraft(current => ({ ...current, [key]: value })); setMessage(''); };
  function save(next?: number, complete = false) {
    setError(''); setMessage('');
    const updates = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== saved.values[key]));
    startTransition(async () => {
      try {
        const result = await saveConfigurationAction(saved.revision, updates, clearSecrets, complete);
        if (result.error) { setError(result.error); return; }
        if (result.configuration) {
          setSaved(result.configuration); setDraft(result.configuration.values); setClearSecrets([]);
          setMessage(complete ? 'Settings saved. Rebuild and redeploy to apply any pending build settings.'
            : result.configuration.pendingBuild.some(key => !fieldKeys || fieldKeys.includes(key)) ? 'Settings saved. Build-dependent changes remain pending.' : 'Settings saved. Runtime changes are active.');
          if (next !== undefined) setSection(next);
          onSaved?.(result.configuration);
        }
      } catch { setError('Could not save settings. Try again.'); }
    });
  }
  return <section className="min-w-0 space-y-6" aria-labelledby={embedded ? undefined : 'panel-settings-title'}>
    {!embedded && <><header className="space-y-2">
      <div className="flex items-center gap-2 text-muted-foreground text-xs"><Settings2 className="size-4" />PANEL CONFIGURATION</div>
      <h2 id="panel-settings-title" className="text-2xl font-semibold tracking-tight">{wizard ? 'Make this panel yours' : 'Panel settings'}</h2>
      <p className="text-sm text-muted-foreground max-w-xl">{wizard
        ? 'Your owner account is verified. Configure your panel here, then review access, processing and groups below.'
        : 'Manage your panel and integrations. Credentials stay private; empty secret fields keep the saved key.'}</p>
    </header>
    {pendingBuild.length > 0 && <aside className="rounded-xl border border-border bg-muted/40 p-4 space-y-2" aria-label="Pending build changes">
      <p className="font-medium text-sm flex items-center gap-2"><RotateCcw className="size-4" />Rebuild & redeploy required</p>
      <p className="text-xs text-muted-foreground">Saved build settings differ from this installation. Run your normal build and redeploy using the same database URL.</p>
      <details className="text-xs"><summary className="cursor-pointer">View {pendingBuild.length} pending settings</summary>
        <ul className="pt-2 space-y-1">{pendingBuild.map(key => <li key={key}>{catalog.find(field => field.key === key)?.label ?? key}</li>)}</ul>
      </details>
    </aside>}</>}
    <div className={embedded ? 'min-w-0' : 'grid gap-6 lg:grid-cols-[10rem_minmax(0,1fr)]'}>
      {!embedded && <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible pb-1">
        {sections.map(([key, name], index) => <button key={key} type="button" disabled={pending}
          aria-current={section === index ? 'step' : undefined} onClick={() => { setSection(index); setError(''); }}
          className={`shrink-0 rounded-lg px-3 py-2 text-left text-sm transition-colors ${section === index ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
          {wizard && <span className="mr-2 tabular-nums opacity-60">{index + 1}</span>}{name}</button>)}
      </nav>}
      <form onSubmit={event => { event.preventDefault(); save(wizard && section < sections.length - 1 ? section + 1 : undefined, wizard && section === sections.length - 1); }}
        className="min-w-0 space-y-6">
        {!embedded && <div className="space-y-1"><h3 className="text-lg font-medium">{title}</h3><p className="text-sm text-muted-foreground">{description}</p></div>}
        {authFields && <p className="text-xs text-muted-foreground break-words">Google redirect URL: <code>{draft.NEXT_PUBLIC_DOMAIN || suggestedOrigin || 'https://your-panel.example'}/api/auth/callback/google</code></p>}
        {storageFields && <p className="text-xs text-muted-foreground">Credential rotations apply when saved. If you also change the storage destination, its credentials activate with the matching build.</p>}
        <FieldGroup className="gap-5">
          {fields.map(field => {
            const value = draft[field.key] ?? field.default;
            const configured = saved.configuredSecrets.includes(field.key) && !clearSecrets.includes(field.key);
            return <Field key={field.key} orientation={field.type === 'boolean' ? 'horizontal' : 'vertical'}>
              <div className="flex-1 min-w-0"><FieldLabel htmlFor={`config-${field.key}`}>{field.label}</FieldLabel>
                <FieldDescription className="text-xs">{field.build ? 'Applies after rebuild & redeploy' : 'Applies when saved'}</FieldDescription></div>
              {field.type === 'boolean' ? <Switch id={`config-${field.key}`} checked={value === '1'} disabled={pending}
                onCheckedChange={checked => change(field.key, checked ? '1' : '0')} />
                : field.type === 'select' ? <select id={`config-${field.key}`} value={value} disabled={pending}
                  onChange={event => change(field.key, event.target.value)} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  {field.choices?.map(choice => <option key={choice} value={choice}>{choice || 'Default'}</option>)}</select>
                : field.type === 'textarea' || field.type === 'json' ? <textarea id={`config-${field.key}`} value={value} disabled={pending}
                  rows={4} onChange={event => change(field.key, event.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-y" />
                : <div className="flex w-full min-w-0 gap-2"><Input id={`config-${field.key}`} disabled={pending}
                  type={field.type === 'secret' ? 'password' : field.type === 'number' ? 'number' : 'text'}
                  min={field.min} max={field.max} value={value} autoComplete="off" spellCheck={false}
                  placeholder={field.type === 'secret' ? configured ? 'Saved — leave empty to keep' : 'Not configured'
                    : field.key === 'NEXT_PUBLIC_DOMAIN' ? suggestedOrigin : undefined}
                  onChange={event => { change(field.key, event.target.value); setClearSecrets(current => current.filter(key => key !== field.key)); }} />
                  {field.type === 'secret' && configured && <Button variant="outline" type="button" disabled={pending}
                    onClick={() => { setClearSecrets(current => [...current, field.key]); change(field.key, ''); }}>Clear</Button>}
                  {field.type === 'secret' && clearSecrets.includes(field.key) && <Button variant="ghost" type="button" disabled={pending}
                    onClick={() => setClearSecrets(current => current.filter(key => key !== field.key))}>Undo clear</Button>}
                </div>}
            </Field>;
          })}
        </FieldGroup>
        <div aria-live="polite" className="text-sm">{error && <p role="alert" className="text-destructive">{error}</p>}
          {message && <p className="text-muted-foreground flex gap-2"><Check className="size-4 shrink-0" />{message}</p>}</div>
        {storageFields && <div className="space-y-3">
          <Button type="button" variant="outline" disabled={checking || pending || dirty} onClick={async () => {
            setChecking(true);
            try { setConnections(await checkConfigurationConnectionsAction()); }
            catch { setConnections({ Connections: 'Unable to check. Try again.' }); }
            finally { setChecking(false); }
          }}>{checking && <LoaderCircle className="animate-spin" />}Check saved connections</Button>
          {connections && <dl aria-live="polite" className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">{Object.entries(connections).map(([name, status]) =>
            <div key={name} className="rounded-lg border border-border p-3 space-y-1"><dt className="font-medium">{name}</dt><dd className="text-muted-foreground">{status}</dd></div>)}</dl>}
        </div>}
        {error.includes('another session') && <Button type="button" variant="outline" onClick={() => window.location.reload()}>Reload settings</Button>}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          {wizard && section > 0 ? <Button type="button" variant="ghost" disabled={pending} onClick={() => setSection(section - 1)}><ArrowLeft />Back</Button>
            : <span className="text-xs text-muted-foreground">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>}
          <Button type="submit" disabled={pending || !wizard && !dirty}>{pending && <LoaderCircle className="animate-spin" />}
            {wizard ? section === sections.length - 1 ? 'Finish setup' : 'Save & continue' : 'Save changes'}{wizard && !pending && <ArrowRight />}</Button>
        </footer>
        {wizard && saved.completed && <Button variant="outline" render={<Link href="/admin/settings" />} nativeButton={false}>Open settings</Button>}
      </form>
    </div>
  </section>;
}
