import { randomBytes } from 'node:crypto';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { ACCESS_LINK_PATH, accessStateCookie } from '@/access/config';
import { getAccessConfig } from '@/access/enrollment';
import { NextResponse } from 'next/server';
import { getConnectorSettings } from '@/access/settings';

export async function GET(request: Request) {
  const config = await getAccessConfig();
  if (!config || !(await getConnectorSettings()).syncEnabled) {
    return new Response('Nileframe Access is unavailable', { status: 404 });
  }

  const query = new URL(request.url).searchParams;
  const action = query.get('action') === 'link' ? 'link' : 'open';
  const section = query.get('section');
  const target = section === 'users' || section === 'integrations' ? section : undefined;
  const session = action === 'link' ? await auth() : null;
  if (action === 'link' && !isVerifiedSession(session)) {
    const signIn = new URL('/sign-in', config.panel);
    signIn.searchParams.set('callbackUrl', ACCESS_LINK_PATH);
    return NextResponse.redirect(signIn, 303);
  }
  const state = randomBytes(32).toString('base64url');
  const destination = new URL('/handoff', config.dashboard);
  destination.searchParams.set('installation', config.installationId);
  destination.searchParams.set('action', action);
  destination.searchParams.set('state', state);
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.cookies.set(accessStateCookie(config.panel), JSON.stringify({
    state, action, target, localId: session?.user?.id,
  }), {
    httpOnly: true,
    secure: config.panel.startsWith('https:'),
    sameSite: 'lax',
    maxAge: 600,
    path: '/',
  });
  return response;
}
