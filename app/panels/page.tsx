import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowUpRight, Grid2X2, Check } from 'lucide-react';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { accessiblePanels } from '@/access/panels';
import { PATH_PANELS, PATH_ROOT, PATH_SIGN_IN, PATH_VERIFY_LOGIN } from '@/app/path';
import { pathForAuthCallback } from '@/auth/redirects';
import { buttonVariants } from '@/components/ui/button';

export const metadata = { title: 'Your panels' };
export const dynamic = 'force-dynamic';

export default async function PanelsPage() {
  const session = await auth();
  if (!isVerifiedSession(session)) {
    redirect(pathForAuthCallback(session?.user?.twoFactorPending ? PATH_VERIFY_LOGIN : PATH_SIGN_IN, PATH_PANELS));
  }
  const directory = await accessiblePanels(session.user.id);
  return <main className="mx-auto w-full max-w-2xl px-1 py-8 sm:py-12">
    <header className="mb-8 space-y-2">
      <p className="text-xs text-dim">Your workspace</p>
      <h1 className="text-2xl font-semibold tracking-tight">Your panels</h1>
      <p className="text-sm text-dim">Switch between the panels linked to your account.</p>
    </header>
    {directory.status === 'ready' && directory.panels.length > 0
      ? <ul className="divide-y divide-border border-y border-border">
        {directory.panels.map(panel => <li key={panel.id} className="flex items-center gap-4 py-5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-dim">
            <Grid2X2 className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="truncate text-sm font-medium">{panel.name}</h2>
            <p className="truncate text-xs text-dim">{new URL(panel.origin).hostname}</p>
            <p className="text-xs capitalize text-dim">{panel.role === 'superadmin' ? 'Owner' : panel.role}</p>
          </div>
          {panel.current ? <span className="flex shrink-0 items-center gap-1.5 text-xs text-dim"><Check className="size-3.5" aria-hidden="true" />Current</span>
            : <a href={new URL('/api/v1/web/start', panel.origin).href}
              className={buttonVariants({ variant: 'outline', size: 'sm' })} aria-label={`Open ${panel.name}`}>
              Open<ArrowUpRight data-icon="inline-end" />
            </a>}
        </li>)}
      </ul>
      : <div className="space-y-4 rounded-xl border border-border p-6">
        <h2 className="text-sm font-medium">{directory.status === 'unavailable' ? 'Panels are temporarily unavailable' : 'No linked panels yet'}</h2>
        <p role="status" className="text-sm text-dim">{directory.status === 'unavailable'
          ? 'We could not load your panel directory. Please try again shortly.'
          : directory.status === 'disabled' ? 'Dashboard connectivity is not enabled for this panel.' : 'Your linked panels will appear here once account sync is complete.'}</p>
        {directory.status === 'unavailable' && <a href={PATH_PANELS} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Try again</a>}
      </div>}
    <Link href={PATH_ROOT} className="mt-8 inline-block text-xs text-dim underline underline-offset-4">Back to media</Link>
  </main>;
}
