'use client';

import type { Session } from 'next-auth';
import { leaveExpiredWebSession } from './web-session-document';

export function createAuthStateFetcher(initialAuth?: Session | null) {
  let previous = initialAuth;
  const fetcher = async (): Promise<Session | null> => {
    const response = await fetch('/api/auth/state', {
      cache: 'no-store', headers: { 'X-Panel-Path': window.location.pathname },
    });
    if (!response.ok) throw new Error('Could not load session');
    const current: Session | null = await response.json();
    if (!current?.user?.id && (previous?.sessionKind === 'web' ||
        response.headers.get('X-Panel-Session-Required') === '1')) {
      // Run before SWR publishes signed-out state and stops the idle watcher.
      // The fresh document request applies the server's current route policy:
      // private content redirects to sign-in; public content loads anonymously.
      leaveExpiredWebSession(window.location.href);
    }
    previous = current;
    return current;
  };
  return Object.assign(fetcher, { reset: () => { previous = null; } });
}
