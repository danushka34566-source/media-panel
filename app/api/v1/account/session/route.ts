import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { readBoundedJson } from '@/access/request';
import { getWebIdleTimeout, recordWebSessionActivity, setWebIdleTimeout } from '@/auth/web-sessions';
import { isWebIdleTimeout, WEB_IDLE_TIMEOUT_ERROR } from '@/auth/web-session-policy';

const reply = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});
async function mutation(request: Request, handler: () => Promise<Response>) {
  const origin = request.headers.get('origin');
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.slice(0, -1);
  const requestOrigin = host && /^https?$/.test(protocol) ? `${protocol}://${host}` : url.origin;
  if (!origin || (origin !== url.origin && origin !== requestOrigin) ||
      (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin'))
    return reply({ error: 'Open this page directly on the panel to continue.' }, 403);
  try { return await handler(); }
  catch { return reply({ error: 'Could not update your session. Try again.' }, 503); }
}

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id || session.user.status !== 'active') return reply({ error: 'Sign in again.' }, 401);
    return reply({ kind: session.sessionKind ?? 'web', session: session.webSession,
      idleTimeoutMinutes: session.webSession?.idleTimeoutMinutes ?? await getWebIdleTimeout(session.user.id) });
  } catch { return reply({ error: 'Could not check your session. Try again.' }, 503); }
}
export function POST(request: Request) {
  return mutation(request, async () => {
    const session = await auth();
    if (!session?.user?.id || session.user.status !== 'active') return reply({ error: 'Sign in again.' }, 401);
    if (session.sessionKind === 'desktop') return reply({ kind: 'desktop' });
    const input = await readBoundedJson(request, 1024) as { elapsedMs?: unknown } | null;
    if (!session.webSession || typeof input?.elapsedMs !== 'number' || !Number.isFinite(input.elapsedMs) ||
        input.elapsedMs < 0 || input.elapsedMs > 60_000) return reply({ error: 'Invalid activity.' }, 400);
    const updated = await recordWebSessionActivity(session.webSession.id, session.user.id, Math.ceil(input.elapsedMs));
    return updated ? reply({ kind: 'web', session: updated }) : reply({ error: 'Sign in again.' }, 401);
  });
}
export function PATCH(request: Request) {
  return mutation(request, async () => {
    const session = await auth();
    if (!isVerifiedSession(session)) return reply({ error: 'Sign in again.' }, 401);
    const input = await readBoundedJson(request, 1024) as { idleTimeoutMinutes?: unknown } | null;
    const minutes = input?.idleTimeoutMinutes;
    if (!isWebIdleTimeout(minutes)) return reply({ error: WEB_IDLE_TIMEOUT_ERROR }, 400);
    if (session.webSession && !await recordWebSessionActivity(session.webSession.id, session.user.id, 0))
      return reply({ error: 'Sign in again.' }, 401);
    await setWebIdleTimeout(session.user.id, minutes);
    return reply({ idleTimeoutMinutes: minutes });
  });
}
