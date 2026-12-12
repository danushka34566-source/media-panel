import { cookies } from 'next/headers';
import { z } from 'zod';
import { ACCESS_STATE_PATTERN, getAccessBootstrapConfig, getEnvironmentAccessConfig } from '@/access/config';
import { enrollmentCookie, type EnrollmentAttempt } from '@/access/begin-enrollment';
import { getAccessConnectorForEnrollment, installAccessConnector, issueOriginProof, unsealAccessData } from '@/access/enrollment';
import { syncAccessMembership } from '@/access/sync';
import { hasCapability } from '@/auth/permissions';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';

const credentials = z.object({
  installationId: z.uuid(), credential: z.string().regex(ACCESS_STATE_PATTERN),
});

export async function GET(request: Request) {
  const config = getAccessBootstrapConfig();
  if (!config) return new Response('The dashboard is unavailable.', { status: 404 });
  const ok = (outcome: string) => new Response(null, {
    status: 303,
    headers: {
      Location: new URL(`/admin/configuration/access?enrollment=${outcome}`, config.panel).href,
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    },
  });
  const search = new URL(request.url).searchParams;
  const state = search.get('state');
  const code = search.get('code');
  if (!state || !code || !ACCESS_STATE_PATTERN.test(state) || !ACCESS_STATE_PATTERN.test(code)) return ok('failed');
  const store = await cookies();
  const name = enrollmentCookie(config.panel);
  const value = store.get(name)?.value;
  if (!value) return ok('expired');
  try {
    const attempt = unsealAccessData<EnrollmentAttempt>(value);
    const session = await auth();
    if (attempt.state !== state || attempt.panel !== config.panel || attempt.expiresAt < Date.now() || !isVerifiedSession(session) ||
        session.user.id !== attempt.userId || !hasCapability(session.user.role, 'manage-integrations')) {
      return ok('failed');
    }
    const previous = await getAccessConnectorForEnrollment();
    if (previous?.installationId !== attempt.installationId) return ok('failed');
    const exchange = async (priorCredential?: string) => {
      const proof = await issueOriginProof(session.user.id);
      return fetch(new URL('/api/v1/connector/enrollment', config.dashboard), {
        method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code, state, verifier: attempt.verifier, panel: config.panel,
          ...proof, priorCredential,
        }),
      }).catch(() => null);
    };
    const first = await exchange(previous?.credential);
    let response = !first || first.status >= 500 ? await exchange(previous?.credential) : first;
    const manual = getEnvironmentAccessConfig();
    if (response?.status === 403 && manual && manual.installationId === attempt.installationId &&
        manual.credential !== previous?.credential) {
      response = await exchange(manual.credential);
    }
    if (!response?.ok) return ok('failed');
    const confirmed = credentials.safeParse(await response.json());
    if (!confirmed.success || (attempt.installationId && confirmed.data.installationId !== attempt.installationId)) {
      return ok('failed');
    }
    await installAccessConnector({ ...config, ...confirmed.data }, attempt.enableUploads);
    store.set(name, '', { path: '/', sameSite: 'lax', secure: config.panel.startsWith('https:'), httpOnly: true, maxAge: 0 });
    const result = await syncAccessMembership().catch(() => 'pending');
    return ok(result === 'synced' ? 'connected' : 'pending');
  } catch {
    return ok('failed');
  }
}
