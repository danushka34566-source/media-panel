import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { ACCESS_STATE_PATTERN } from '@/access/config';
import { getAccessConfig } from '@/access/enrollment';
import { accessRequest, readBoundedJson } from '@/access/request';
import { getConnectorSettings } from '@/access/settings';
import { auth, signInWithAccessIdentity } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';

const headers = { 'Cache-Control': 'no-store' };
const desktopHeader = 'x-nileframe-desktop';
const cookieName = (secure: boolean) =>
  secure ? '__Host-nileframe-desktop-binding' : 'nileframe-desktop-binding';

const reply = (data: object, status = 200) => Response.json(data, { status, headers });

export async function GET(request: Request) {
  const config = await getAccessConfig();
  if (!config || request.headers.get(desktopHeader) !== '1' ||
      !(await getConnectorSettings()).syncEnabled) return reply({ error: 'Unavailable' }, 404);
  const nonce = randomBytes(32).toString('base64url');
  const secure = config.panel.startsWith('https:');
  (await cookies()).set(cookieName(secure), nonce, {
    path: '/', httpOnly: true, secure, sameSite: 'strict', maxAge: 120,
  });
  return reply({ nonce });
}

export async function POST(request: Request) {
  const config = await getAccessConfig();
  if (!config || request.headers.get(desktopHeader) !== '1' ||
      !(await getConnectorSettings()).syncEnabled) return reply({ error: 'Unavailable' }, 404);
  const store = await cookies();
  const secure = config.panel.startsWith('https:');
  const name = cookieName(secure);
  const nonce = store.get(name)?.value;
  const input = await readBoundedJson(request, 4096) as {
    code?: unknown
    verifier?: unknown
    reuseSession?: unknown
  } | null;
  if (!nonce || !ACCESS_STATE_PATTERN.test(nonce) ||
      typeof input?.code !== 'string' || !ACCESS_STATE_PATTERN.test(input.code) ||
      typeof input.verifier !== 'string' || !ACCESS_STATE_PATTERN.test(input.verifier)) {
    return reply({ error: 'Invalid or expired connection' }, 400);
  }
  store.set(name, '', {
    path: '/', httpOnly: true, secure, sameSite: 'strict', maxAge: 0,
  });

  try {
    const state = createHash('sha256').update(`${nonce}.${input.verifier}`).digest('base64url');
    const response = await accessRequest(config, 'handoffs', {
      code: input.code, state, action: 'desktop-open',
    });
    if (!response.ok) return reply({ error: 'This account cannot open the panel' }, 403);

    const { localId, googleSubject, verifiedEmail } = await response.json() as {
      localId?: unknown
      googleSubject?: unknown
      verifiedEmail?: unknown
    };
    if (typeof localId !== 'string' || !localId) return reply({ error: 'Access denied' }, 403);

    // A fresh directory grant is still required on every open. Reusing the
    // matching verified panel cookie avoids creating a new MFA challenge merely
    // because the native window was closed or another panel was selected.
    if (input.reuseSession === true) {
      const session = await auth();
      if (isVerifiedSession(session) && session.user.id === localId) {
        return reply({ nextPath: '/', reusedSession: true, accountId: localId });
      }
    }

    const signIn = await signInWithAccessIdentity(
      localId, typeof googleSubject === 'string' ? googleSubject : undefined,
      typeof verifiedEmail === 'string' ? verifiedEmail : undefined,
    );
    if (signIn === 'denied') return reply({ error: 'Access denied' }, 403);
    return reply({ nextPath: signIn === 'verification' ? '/verify-login' : '/', reusedSession: false });
  } catch {
    return reply({ error: 'Nileframe Access is temporarily unavailable' }, 503);
  }
}
