import {
  IS_PREVIEW,
  BASE_URL,
  VERCEL_BYPASS_KEY,
} from '@/app/config';
import { privateRuntimeSettings } from '@/configuration/private-runtime';

export const fetchWithBypass: typeof fetch = async (url, options) => {
  const ownOrigin = (() => {
    try { return BASE_URL && new URL(typeof url === 'string' || url instanceof URL ? url : url.url).origin === new URL(BASE_URL).origin; }
    catch { return false; }
  })();
  const secret = IS_PREVIEW && ownOrigin ? (await privateRuntimeSettings()).VERCEL_AUTOMATION_BYPASS_SECRET : undefined;
  if (!secret) return fetch(url, options);
  const headers = new Headers(options?.headers ?? (url instanceof Request ? url.headers : undefined));
  headers.set(VERCEL_BYPASS_KEY, secret);
  return fetch(url, { ...options, headers });
};
