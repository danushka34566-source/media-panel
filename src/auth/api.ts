import { auth } from './server';
import { hasCapability, type AuthCapability } from './permissions';
import { isVerifiedSession } from './session';
import { runtimeConfiguration } from '@/configuration/runtime';
import { timingSafeEqual } from 'node:crypto';

const getBearerToken = (authorization?: string | null) => {
  if (!authorization) { return undefined; }
  const [scheme, token] = authorization.split(/\s+/, 2);
  if (!scheme || !token) { return undefined; }
  return scheme.toLowerCase() === 'bearer' ? token : undefined;
};

export const isSessionAuthorized = async (capability: AuthCapability) => {
  const session = await auth();
  return isVerifiedSession(session) &&
    hasCapability(session.user.role, capability);
};

export const isAutomationApiAuthorized = async (
  request: Request,
  capability: AuthCapability = 'upload',
) => {
  if (await isSessionAuthorized(capability)) { return true; }

  const secret = (await runtimeConfiguration()).AUTOMATION_API_SECRET;
  if (!secret) { return false; }
  const bearerToken = getBearerToken(request.headers.get('authorization'));
  return Boolean(bearerToken && Buffer.byteLength(bearerToken) === Buffer.byteLength(secret) &&
    timingSafeEqual(Buffer.from(bearerToken), Buffer.from(secret)));
};
