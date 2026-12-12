import { cookies } from 'next/headers';
import { accessStateCookie, ACCESS_STATE_PATTERN, getPanelHandoffDestination } from '@/access/config';
import { getAccessConfig } from '@/access/enrollment';
import { accessRequest } from '@/access/request';
import { auth, signInWithAccessIdentity } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { getConnectorSettings } from '@/access/settings';

export async function GET(request: Request) {
  const config = await getAccessConfig();
  if (!config || !(await getConnectorSettings()).syncEnabled) {
    return new Response('Nileframe Access is unavailable', { status: 404 });
  }
  const query = new URL(request.url).searchParams;
  const state = query.get('state');
  const code = query.get('code');
  const store = await cookies();
  const cookieName = accessStateCookie(config.panel);
  const saved = store.get(cookieName);
  const result = (path: string) => new Response(null, {
    status: 303,
    headers: {
      Location: new URL(path, config.panel).href,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
  let pending: { state?: string; action?: string; localId?: string; target?: string } = {};
  try { if (saved) pending = JSON.parse(saved.value) ?? {}; } catch { /* Invalid cookie. */ }
  if (!state || !ACCESS_STATE_PATTERN.test(state) || pending.state !== state) {
    return result('/sign-in?nileframe=expired');
  }
  store.set(cookieName, '', {
    path: '/', maxAge: 0, httpOnly: true, sameSite: 'lax',
    secure: config.panel.startsWith('https:'),
  });
  if (!code || !ACCESS_STATE_PATTERN.test(code) ||
      (pending.action !== 'link' && pending.action !== 'open')) {
    return result('/sign-in?nileframe=access');
  }
  const session = await auth();
  if (pending.action === 'link' &&
      (!isVerifiedSession(session) || session.user.id !== pending.localId)) {
    return result('/sign-in?nileframe=link');
  }
  try {
    const response = await accessRequest(config, 'handoffs', {
      code, state, action: pending.action, localId: pending.localId,
    });
    if (!response.ok) return result(`/sign-in?nileframe=${pending.action === 'link' ? 'link' : 'access'}`);
    const { localId, googleSubject, verifiedEmail } = await response.json() as {
      localId?: unknown
      googleSubject?: unknown
      verifiedEmail?: unknown
    };
    if (typeof localId !== 'string' || !localId) return result('/sign-in?nileframe=access');
    if (pending.action === 'link') return result('/profile?nileframe=linked');
    const destination = getPanelHandoffDestination(pending.target);
    if (isVerifiedSession(session) && session.user.id === localId) return result(destination);
    const signedIn = await signInWithAccessIdentity(
      localId, typeof googleSubject === 'string' ? googleSubject : undefined,
      typeof verifiedEmail === 'string' ? verifiedEmail : undefined,
    );
    if (signedIn === 'verification') {
      return result(`/verify-login?${new URLSearchParams({ callbackUrl: destination })}`);
    }
    if (signedIn === 'denied') return result('/sign-in?nileframe=access');
    return result(destination);
  } catch {
    return result('/sign-in?nileframe=unavailable');
  }
}
