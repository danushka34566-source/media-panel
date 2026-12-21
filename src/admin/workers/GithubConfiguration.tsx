'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfigurationEditor, { type ConfigurationView } from '@/configuration/ConfigurationEditor';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export default function GithubConfiguration({ initial }: { initial: ConfigurationView }) {
  const [configuration, setConfiguration] = useState(initial);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  let callback = '';
  try {
    const domain = configuration.values.NEXT_PUBLIC_DOMAIN;
    if (domain) callback = new URL('/api/workers/github/callback', domain.includes('://') ? domain : `https://${domain}`).href;
  } catch { /* The existing Panel URL editor validates the configured origin. */ }
  const configured = Boolean(configuration.values.GITHUB_CLIENT_ID && configuration.configuredSecrets.includes('GITHUB_CLIENT_SECRET'));
  return <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-medium">GitHub OAuth App</h2>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Configure GitHub</Button></div>
    <p className="text-sm text-muted-foreground">{configured ? 'Credentials saved.' : 'Add your GitHub client ID and client secret.'} Settings are stored in the panel database and apply immediately.</p>
    <p className="text-sm text-muted-foreground">Uses the existing Panel URL from Settings. Set this authorization callback in your GitHub OAuth App:</p>
    {callback ? <code className="break-all rounded-md bg-muted p-2 text-xs">{callback}</code> : <p className="text-sm text-destructive">Configure the Panel URL in Settings first.</p>}
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>GitHub workers</DialogTitle>
        <DialogDescription>Use your OAuth App credentials. Leave the secret blank to keep it. Changing OAuth Apps requires reconnecting the accounts.</DialogDescription></DialogHeader>
        <ConfigurationEditor key={configuration.revision} initial={configuration} fieldKeys={['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']}
          onBusyChange={setBusy} onSaved={saved => { setConfiguration(saved); setBusy(false); setOpen(false); router.refresh(); }} />
      </DialogContent>
    </Dialog>
  </section>;
}
