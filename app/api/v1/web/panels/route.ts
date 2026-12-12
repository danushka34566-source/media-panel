import { getAccessConfig } from '@/access/enrollment';
import { accessRequest } from '@/access/request';
import { getConnectorSettings } from '@/access/settings';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';

const reply = (switchable: boolean) => Response.json({ switchable }, {
  headers: { 'Cache-Control': 'private, no-store' },
});

export async function GET() {
  const session = await auth();
  if (!isVerifiedSession(session)) return reply(false);
  try {
    const config = await getAccessConfig();
    if (!config || !(await getConnectorSettings()).syncEnabled) return reply(false);
    const response = await accessRequest(config, 'panels', { localId: session.user.id }, 3_000);
    if (!response.ok) return reply(false);
    return reply((await response.json()).switchable === true);
  } catch {
    return reply(false);
  }
}
