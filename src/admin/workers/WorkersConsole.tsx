'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, GitFork, RefreshCw, Server, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Empty, EmptyDescription } from '@/components/ui/empty';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import BackendStats from '../stats/BackendStats';
import type { BackendStatus } from '../stats/status-state';

type Account = { id: string; login: string; enabled: boolean; worker_limit: number; error: string | null; checked_at: string | null;
  provision_state: string; discovery_page: number; backoff_until: string | null; external_active: number };
type Repository = { id: string; account_id: string; full_name: string; enabled: boolean; ready_sha: string | null };
type Run = { id: string; account_id: string; repository_name: string; state: string; url: string | null;
  busy: boolean; conclusion: string | null; created_at: string; github_run_id?: string; touched_at?: string };
type Inventory = { accounts: Account[]; repositories: Repository[]; runs: Run[]; oauthConfigured: boolean };
const activeStates = new Set(['reserved', 'uncertain', 'queued', 'in_progress', 'draining']);
const date = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not checked yet';

function AccountControls({ account, busy, act }: { account: Account; busy: boolean;
  act: (value: Record<string, unknown>) => Promise<void> }) {
  const [limit, setLimit] = useState(account.worker_limit);
  return <FieldGroup className="min-w-0 w-full flex-row flex-wrap items-center gap-3 sm:w-auto sm:min-w-80">
    <Field orientation="horizontal" className="w-auto"><Switch aria-label={`Enable ${account.login} workers`}
      checked={account.enabled} disabled={busy} onCheckedChange={enabled => void act({ action: 'configure', account: account.id,
        enabled, limit: account.worker_limit })} /><FieldLabel>{account.enabled ? 'Enabled' : 'Paused'}</FieldLabel></Field>
    <Field orientation="horizontal" className="w-auto"><FieldLabel htmlFor={`limit-${account.id}`}>Run limit</FieldLabel><Input id={`limit-${account.id}`} aria-label={`${account.login} maximum workers`} className="w-16"
      type="number" min={1} max={5} value={limit} disabled={busy} onChange={event => setLimit(Number(event.target.value))} /></Field>
    <Button variant="outline" size="sm" disabled={busy || limit === account.worker_limit || !Number.isInteger(limit) || limit < 1 || limit > 5}
      onClick={() => void act({ action: 'configure', account: account.id, enabled: account.enabled, limit })}>Save limit</Button>
  </FieldGroup>;
}

export default function WorkersConsole({ initialStatus, configuration, configurationRevision, authorizationResult }: {
  initialStatus?: BackendStatus; configuration?: ReactNode; configurationRevision?: number; authorizationResult?: string
}) {
  const [tab, setTab] = useState<'queue' | 'accounts' | 'configuration'>(authorizationResult ? 'accounts' : 'queue');
  const [inventory, setInventory] = useState<Inventory>();
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(authorizationResult === 'connected' ? 'GitHub account connected. Repository setup will continue automatically.' :
    authorizationResult ? 'GitHub authorization failed. Reconnect and grant repository and workflow access.' : '');
  const [confirm, setConfirm] = useState<{ title: string; description: string; payload: Record<string, unknown> }>();
  const load = useCallback(async () => {
    const version = generation.current;
    try {
      const response = await fetch('/api/workers', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Worker accounts could not be loaded.');
      if (generation.current === version) { setInventory(data); setReadError(''); }
    } catch (reason) {
      if (generation.current === version) setReadError(reason instanceof Error ? reason.message : 'Worker accounts could not be loaded.');
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [load, configurationRevision]);
  const act = async (payload: Record<string, unknown>) => {
    if (busy) return;
    generation.current += 1;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/workers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The operation could not be completed.');
      generation.current += 1;
      setInventory(data); setReadError(''); setConfirm(undefined); setNotice('Worker settings updated.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The operation could not be completed.'); }
    finally { setBusy(false); }
  };
  const active = inventory?.runs.filter(run => activeStates.has(run.state)) ?? [];
  return <div className="flex min-w-0 flex-col gap-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-semibold tracking-tight">Workers</h1><p className="mt-1 text-sm text-dim">Processing, registration and GitHub runner capacity.</p></div>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}><RefreshCw data-icon="inline-start" />Refresh</Button>
    </header>
    <Tabs value={tab} onValueChange={value => setTab(value as typeof tab)} className="min-w-0 gap-4">
      <TabsList variant="line" aria-label="Worker views" className="h-auto! w-full flex-wrap justify-start gap-2">
        <TabsTrigger value="queue"><Server />Activity</TabsTrigger>
        <TabsTrigger value="accounts"><GitFork />Accounts</TabsTrigger>
        {configuration && <TabsTrigger value="configuration"><Settings2 />Configuration</TabsTrigger>}
      </TabsList>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {readError && <Alert variant="destructive"><AlertDescription>{readError}</AlertDescription></Alert>}
      {busy && <p role="status" className="text-sm text-muted-foreground">Applying worker changes…</p>}
      {notice && <p role="status" className="text-sm text-dim">{notice}</p>}
      <TabsContent value="queue">{tab === 'queue' && <BackendStats initialStatus={initialStatus} />}</TabsContent>
      {configuration && <TabsContent value="configuration">{configuration}</TabsContent>}
      <TabsContent value="accounts" className="flex min-w-0 flex-col gap-4">
        <section className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border p-4">
          <div className="flex min-w-0 flex-col gap-1"><h2 className="font-medium">Runner accounts</h2>
            <p className="max-w-xl text-sm text-dim">Each account runs up to five processors across its selected repositories. Processors drain multiple jobs, exit after a minute without work and roll over before six hours.</p>
            <p className="text-xs text-dim">{active.length} active or awaiting confirmation · {inventory?.accounts.length ?? 0} connected accounts</p></div>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy || !inventory?.accounts.length} onClick={() => void act({ action: 'reconcile' })}>Reconcile runs</Button>
            <Button size="sm" disabled={!inventory?.oauthConfigured} onClick={() => window.location.assign('/api/workers/github/connect')}><GitFork data-icon="inline-start" />Connect account</Button></div>
        {inventory && !inventory.oauthConfigured && <div className="flex w-full flex-wrap items-center gap-3 text-sm text-dim">
          <p>GitHub OAuth needs to be configured in the panel settings.</p>
          {configuration && <Button variant="outline" size="sm" onClick={() => setTab('configuration')}>Configure GitHub</Button>}
        </div>}
        </section>
        {!inventory && !error && !readError && <p role="status" className="text-sm text-dim">Loading worker accounts…</p>}
      {inventory?.accounts.length === 0 && <Empty className="border"><EmptyDescription>Connect a GitHub account to prepare its Nileframe repository automatically. Review the repository selection, then enable processors. Existing manually configured processors remain under Activity.</EmptyDescription></Empty>}
        {inventory?.accounts.map(account => <section key={account.id} className="min-w-0 rounded-xl border border-border">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-4"><div className="min-w-0"><h3 className="break-all font-medium">{account.login}</h3><p className="mt-1 text-xs text-dim">Last reconciliation: {date(account.checked_at)}</p>
            <p className="mt-1 text-xs text-dim">{account.provision_state === 'discovering' ? `Discovering repositories · page ${account.discovery_page}` : account.provision_state?.replaceAll('_', ' ')}{account.backoff_until ? ` · Retry after ${date(account.backoff_until)}` : ''}</p></div>
          <AccountControls key={`${account.id}:${account.worker_limit}`} account={account} busy={busy} act={act} /></div>
          <div className="flex flex-col gap-3 p-4">
            <p className="text-xs text-dim">{inventory.runs.filter(run => run.account_id === account.id && activeStates.has(run.state)).length} managed runs · {account.external_active ?? 0} other processor runs · limit {account.worker_limit}</p>
            {account.error && <Alert><AlertDescription>{account.error}</AlertDescription></Alert>}
            <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'discover', account: account.id })}>Discover repositories</Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'discover', account: account.id, fork: true })}>Reuse or fork Nileframe</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm({ title: `Disconnect ${account.login}?`, description: 'Remove saved authorization and local run history after every run has finished. Repositories and media are preserved.', payload: { action: 'disconnect', account: account.id } })}>Disconnect</Button></div>
            <ul className="divide-y divide-border">{inventory.repositories.filter(repo => repo.account_id === account.id).map(repo => <li key={repo.id} className="flex min-w-0 flex-col items-stretch gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{repo.full_name}</p><p className="text-xs text-dim">{repo.ready_sha ? `Synchronized · ${repo.ready_sha.slice(0, 7)}` : 'Synchronization required'} · ID {repo.id}</p></div>
              <div className="flex items-center gap-3"><Switch checked={repo.enabled} disabled={busy} aria-label={`Use ${repo.full_name}`} onCheckedChange={enabled => void act({ action: 'repository', account: account.id, repository: repo.id, enabled })} />
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'sync', account: account.id, repository: repo.id })}>Sync processor</Button></div></li>)}</ul>
          </div>
        </section>)}
        {!!inventory?.runs.length && <section className="rounded-xl border border-border"><h2 className="border-b border-border p-4 font-medium">Recent runs</h2>
          <ul className="divide-y divide-border">{inventory.runs.map(run => <li key={run.id} className="flex min-w-0 flex-col items-stretch gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 text-sm"><span className="break-all font-medium">{run.repository_name}</span>
              <Badge variant="secondary">{run.state === 'in_progress' ? run.busy ? 'Processing' : 'Idle / waiting' : run.state.replaceAll('_', ' ')}{run.conclusion ? ` · ${run.conclusion}` : ''}</Badge></div>
            <p className="mt-1 text-xs text-dim">{run.github_run_id ? `GitHub #${run.github_run_id}` : 'Awaiting GitHub run ID'} · {date(run.created_at)}</p>
            <details className="mt-1 text-xs text-dim"><summary className="cursor-pointer">Run identity</summary><p className="mt-1 break-all">{run.id}</p><p>Last heartbeat: {date(run.touched_at ?? null)}</p></details>
            {run.state === 'uncertain' && <p className="mt-1 text-xs text-muted-foreground">Awaiting GitHub confirmation. This reservation still occupies a slot.</p>}</div>
            <div className="flex flex-wrap gap-2">{run.url && <Button size="sm" variant="ghost" render={<a href={run.url} target="_blank" rel="noreferrer" />}>Logs<ExternalLink data-icon="inline-start" /></Button>}
              {activeStates.has(run.state) && <><Button size="sm" variant="outline" disabled={busy || run.state === 'draining'} onClick={() => void act({ action: 'drain', account: run.account_id, run: run.id })}>Drain</Button>
                <Button size="sm" variant="ghost" disabled={busy || !run.url} onClick={() => setConfirm({ title: 'Cancel this GitHub run?', description: 'Interrupt the runner. Its unfinished media assignment will be released or recovered by its processing lease.', payload: { action: 'cancel', account: run.account_id, run: run.id } })}>Cancel</Button></>}
            </div></li>)}</ul></section>}
      </TabsContent>
    </Tabs>
    <Dialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !busy) setConfirm(undefined); }}><DialogContent><DialogHeader><DialogTitle>{confirm?.title}</DialogTitle><DialogDescription>{confirm?.description}</DialogDescription></DialogHeader>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setConfirm(undefined)}>Keep current setup</Button><Button variant="destructive" disabled={busy} onClick={() => confirm && void act(confirm.payload)}>{busy ? 'Working…' : 'Confirm'}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
