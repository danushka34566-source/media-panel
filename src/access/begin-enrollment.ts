import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAccessBootstrapConfig } from './config';
import { getAccessConnectorForEnrollment, sealAccessData } from './enrollment';
import { META_TITLE } from '@/app/config';

export type EnrollmentAttempt = {
  state: string
  verifier: string
  userId: string
  expiresAt: number
  enableUploads: boolean
  panel: string
  installationId?: string
};

export const enrollmentCookie = (panel: string) =>
  panel.startsWith('https:') ? '__Host-access-enrollment' : 'access-enrollment';

export async function beginAccessEnrollment(userId: string, enableUploads: boolean) {
  const config = getAccessBootstrapConfig();
  if (!config) throw new Error(
    'Check the dashboard address and the panel’s existing app URL.',
  );
  const previous = await getAccessConnectorForEnrollment();
  const attempt: EnrollmentAttempt = {
    state: randomBytes(32).toString('base64url'),
    verifier: randomBytes(32).toString('base64url'),
    userId, enableUploads,
    panel: config.panel, installationId: previous?.installationId,
    expiresAt: Date.now() + 10 * 60_000,
  };
  (await cookies()).set(enrollmentCookie(config.panel), sealAccessData(attempt), {
    path: '/', secure: config.panel.startsWith('https:'), httpOnly: true, sameSite: 'lax', maxAge: 600,
  });
  const domain = new URL(config.panel).hostname;
  const url = new URL('/setup', config.dashboard);
  url.search = new URLSearchParams({
    panel: config.panel,
    name: META_TITLE.trim().slice(0, 100) || domain,
    state: attempt.state,
    challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
    ...(previous && { installation: previous.installationId }),
  }).toString();
  redirect(url.href);
}
