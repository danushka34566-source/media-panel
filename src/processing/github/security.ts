import 'server-only';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';

export function managedPanelOrigin() {
  const configured = process.env.NILEFRAME_WORKER_PANEL_URL || process.env.AUTH_URL || process.env.NEXTAUTH_URL ||
    (process.env.NEXT_PUBLIC_DOMAIN ? `https://${process.env.NEXT_PUBLIC_DOMAIN.replace(/^https?:\/\//, '')}` : '');
  if (!configured) throw new Error('Configure NILEFRAME_WORKER_PANEL_URL with this panel’s public HTTPS origin.');
  const url = new URL(configured.includes('://') ? configured : `https://${configured}`);
  if (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Worker panel URL must use HTTPS.');
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Worker panel URL must be an origin without a path or credentials.');
  return url.origin;
}

export class WorkerAccessError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function workerAdministrator(request?: Request, mutation = false) {
  const session = await auth();
  if (!isVerifiedSession(session)) throw new WorkerAccessError(401, 'Administrator sign-in required.');
  if (!hasCapability(session.user.role, 'manage-integrations')) throw new WorkerAccessError(403, 'Administrator access required.');
  if (mutation && request?.headers.get('origin') !== managedPanelOrigin()) throw new WorkerAccessError(403, 'Request origin was rejected.');
  return session.user.id;
}
