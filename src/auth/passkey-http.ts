import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { BASE_URL, META_TITLE } from '@/app/config';
import { readBoundedJson } from '@/access/request';
import { auth } from './server';
import { findUserById } from './users';
import { isVerifiedSession } from './session';
import { limitPasskeyRequests, PasskeyError } from './passkeys';

export function passkeyConfiguration() {
  try {
    const url = new URL(process.env.AUTH_URL?.trim() || process.env.NEXTAUTH_URL?.trim() || BASE_URL || '');
    if (url.username || url.password || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) throw new Error();
    return { origin: url.origin, rpId: url.hostname, name: META_TITLE };
  } catch { throw new PasskeyError(503, 'Passkeys are unavailable for this site. Use another sign-in method.'); }
}
export function passkeyReply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store',
    ...(status === 429 ? { 'Retry-After': '60' } : {}) } });
}
export async function passkeyRoute(request: Request, handler: (rp: ReturnType<typeof passkeyConfiguration>) => Promise<Response>) {
  try {
    const rp = passkeyConfiguration();
    if (!['GET','HEAD'].includes(request.method) && (request.headers.get('origin') !== rp.origin ||
        (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin'))) {
      throw new PasskeyError(403, 'Open this page directly on the panel to continue.');
    }
    return await handler(rp);
  } catch (error) {
    if (error instanceof PasskeyError) return passkeyReply({ error: error.message }, error.status);
    console.warn('Passkey request failed', error instanceof Error ? error.name : 'Unknown error');
    return passkeyReply({ error: 'Passkeys are temporarily unavailable. Please try again or use another sign-in method.' }, 503);
  }
}
export async function passkeyUser() {
  const session = await auth();
  if (!isVerifiedSession(session)) throw new PasskeyError(401, 'Complete sign-in before managing passkeys.');
  const user = await findUserById(session.user.id);
  if (!user || user.status !== 'active') throw new PasskeyError(401, 'Sign in again to continue.');
  return user;
}
export async function passkeyBinding(rp: ReturnType<typeof passkeyConfiguration>, create = false, rateLimit = true) {
  const store = await cookies();
  const secure = rp.origin.startsWith('https:');
  const name = secure ? '__Host-passkey-browser' : 'passkey-browser';
  let binding = store.get(name)?.value;
  if (!binding || !/^[A-Za-z0-9_-]{43}$/.test(binding)) {
    if (!create) throw new PasskeyError(400, 'This passkey request expired. Please try again.');
    binding = randomBytes(32).toString('base64url');
    store.set(name, binding, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge: 600 });
  }
  if(rateLimit)await limitPasskeyRequests(binding);
  return binding;
}
const encoded = z.string().min(1).max(2048).regex(/^[A-Za-z0-9_-]+$/);
export const passkeyResponseShape = z.object({
  id: encoded, rawId: encoded, type: z.literal('public-key'),
  response: z.record(z.string(),z.unknown()), clientExtensionResults: z.record(z.string(),z.unknown()),
}).passthrough();
export const passkeyName = z.string().trim().min(1).max(64).refine(value => !/[\x00-\x1f\x7f]/.test(value));
export async function passkeyJson<T>(request: Request, shape: z.ZodType<T>): Promise<T> {
  const result = shape.safeParse(await readBoundedJson(request,64*1024));
  if (!result.success) throw new PasskeyError(400, 'Some passkey details are invalid. Please try again.');
  return result.data;
}
export async function passkeyId(context: { params: Promise<{ id: string }> }) {
  const parsed = z.uuid().safeParse((await context.params).id);
  if (!parsed.success) throw new PasskeyError(404, 'Passkey not found.');
  return parsed.data;
}
