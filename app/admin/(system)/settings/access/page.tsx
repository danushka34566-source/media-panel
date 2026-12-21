import { getAccessBootstrapConfig } from '@/access/config';
import { beginAccessEnrollment } from '@/access/begin-enrollment';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings, saveConnectorSettings } from '@/access/settings';
import { syncAccessMembership } from '@/access/sync';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { isVerifiedSession } from '@/auth/session';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import AccessToggles from './AccessToggles';

const page = '/admin/settings/access';

async function administrator() {
  const session = await auth();
  if (!isVerifiedSession(session) || !hasCapability(session.user.role, 'manage-integrations')) notFound();
  return session.user.id;
}

async function syncNow() {
  'use server';
  await administrator();
  const outcome = await syncAccessMembership().catch(() => 'failed');
  redirect(`${page}?sync=${outcome}`);
}

async function save(form: FormData) {
  'use server';
  const userId = await administrator();
  const enabled = form.has('sync');
  if (enabled && !await getAccessConfig()) return beginAccessEnrollment(userId, true);
  await saveConnectorSettings(enabled);
  const outcome = await syncAccessMembership().catch(() => 'pending');
  redirect(`${page}?saved=1&sync=${outcome}`);
}

async function reconnect() {
  'use server';
  const userId = await administrator();
  return beginAccessEnrollment(userId, (await getConnectorSettings()).desktopUploads);
}

export default async function AccessConfiguration({ searchParams }: {
  searchParams: Promise<{ sync?: string; saved?: string; enrollment?: string }>;
}) {
  await administrator();
  const bootstrap = getAccessBootstrapConfig();
  if (!bootstrap) return <section className="mx-auto flex max-w-xl flex-col gap-4 px-5 py-8">
    <h1 className="text-2xl font-semibold">Nileframe Access</h1>
    <p>
      Set the dashboard address in the panel configuration.
      {' '}This connection uses the panel’s existing app URL.
    </p>
    <Link href="/integrations" className="underline">
      Manage your connected applications
    </Link>
  </section>;
  const [{ sync, saved, enrollment }, settings, connected] = await Promise.all([
    searchParams, getConnectorSettings(), getAccessConfig(),
  ]);
  return <section className="mx-auto flex max-w-xl flex-col gap-5 px-5 py-8">
    <h1 className="text-2xl font-semibold">Nileframe Access</h1>
    <p>Sync account status, access levels and sign-in method availability.</p>
    <Link href="/integrations" className="underline">
      Manage your connected applications
    </Link>
    <dl className="flex flex-col gap-2">
      <dt className="font-medium">Access dashboard</dt>
      <dd><a href={bootstrap.dashboard} className="underline">{bootstrap.dashboard}</a></dd>
      <dt className="font-medium">Connection</dt>
      <dd className="break-all">{connected?.installationId ?? 'Awaiting approval'}</dd>
    </dl>
    <AccessToggles settings={{ ...settings, syncEnabled: Boolean(connected && settings.syncEnabled) }} action={save} />
    {!connected && <p className="text-sm">Enable Dashboard sync and save to open the approval page.</p>}
    {connected && <div className="flex flex-wrap gap-3">
      <form action={syncNow}>
        <button className="rounded-md border px-3 py-2" type="submit">Sync users now</button>
      </form>
      <form action={reconnect}>
        <button className="rounded-md border px-3 py-2" type="submit">Reconnect dashboard</button>
      </form>
    </div>}
    {saved && <p role="status">Settings saved.</p>}
    {enrollment === 'connected' && <p role="status">The dashboard is connected and accounts are synced.</p>}
    {enrollment === 'pending' && <p role="status">The dashboard is connected. The first sync will retry automatically.</p>}
    {(enrollment === 'failed' || enrollment === 'expired') && <p role="alert">Approval could not be confirmed. Start the connection again.</p>}
    {sync === 'synced' && <p role="status">Memberships synced.</p>}
    {sync === 'paused' && <p role="status">The dashboard has been told that this panel is paused.</p>}
    {sync === 'paused-by-dashboard' && <p role="status">This installation is paused in the dashboard.</p>}
    {sync === 'pending' && <p role="status">The connector will retry automatically.</p>}
    {sync === 'busy' && <p role="status">A sync is already running.</p>}
    {sync === 'failed' && <p role="status">Sync failed. Check the connector settings and server logs.</p>}
  </section>;
}
