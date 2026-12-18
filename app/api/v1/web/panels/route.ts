import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { accessiblePanels } from '@/access/panels';

const reply = (switchable: boolean) => Response.json({ switchable }, {
  headers: { 'Cache-Control': 'private, no-store' },
});

export async function GET(request: Request) {
  const session = await auth();
  if (new URL(request.url).searchParams.get('includePanels') === '1') {
    if (!isVerifiedSession(session)) return Response.json({ status: 'unauthorized', panels: [] }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    const directory = await accessiblePanels(session.user.id);
    return Response.json(directory, { status: directory.status === 'ready' ? 200 : 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!isVerifiedSession(session)) return reply(false);
  const directory = await accessiblePanels(session.user.id);
  return reply(directory.status === 'ready' &&
    new Set(directory.panels.map(panel => panel.id)).size > 1 &&
    directory.panels.some(panel => !panel.current));
}
