'use client';
import { useEffect } from 'react';
import { useAppState } from '@/app/AppState';
import { leaveExpiredWebSession } from './web-session-document';
import { isWebUserActivity, isWebSessionState, webSessionDeadline, WEB_ACTIVITY_INTERVAL_MS, WEB_SESSION_ENDPOINT,
  WEB_SESSION_POLICY_CHANGED, type WebSessionState } from './web-session-policy';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const;
const RETRY_MS = 15_000;
const CHECK_MS = 30_000;
const activityKey = (id: string) => `media-panel:web-session-activity:${id}`;
export default function IdleSessionLogout() {
  const { isUserSignedIn, userId } = useAppState();
  useEffect(() => {
    if (!isUserSignedIn) return;
    let session: WebSessionState | undefined;
    let offset = 0, latestInput = 0, inputVersion = 0, savedVersion = 0;
    let lastPost = -Infinity, lastLocalWrite = -Infinity;
    let disposed = false, desktop = false, loggingOut = false, checking = false, posting = false;
    let timer: ReturnType<typeof setTimeout> | undefined, flushTimer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const now = () => Date.now() - offset;
    const sharedActivity = () => {
      if (!session) return 0;
      try {
        const value = Number(localStorage.getItem(activityKey(session.id)));
        return Number.isFinite(value) && value <= now() + 2000 ? value : 0;
      } catch { return 0; }
    };
    const latest = () => Math.max(session?.lastActivityAt ?? 0, latestInput, sharedActivity());
    const flushLocal = () => {
      if (!session || !latestInput) return;
      try { localStorage.setItem(activityKey(session.id), String(Math.max(latestInput, sharedActivity()))); } catch {}
      lastLocalWrite = Date.now();
    };
    const logout = () => {
      if (disposed || loggingOut || desktop) return;
      loggingOut = true; clearTimeout(timer); clearTimeout(flushTimer);
      leaveExpiredWebSession(window.location.href);
    };
    const schedule = (retry = false) => {
      clearTimeout(timer);
      if (disposed || desktop || loggingOut) return;
      const remaining = session ? webSessionDeadline(session, latest()) - now() : RETRY_MS;
      timer = setTimeout(() => { void check(); }, retry ? RETRY_MS : Math.max(1, Math.min(CHECK_MS, remaining)));
    };
    const accept = (value: WebSessionState) => {
      if (disposed || loggingOut) return;
      if (session?.id !== value.id) { latestInput = 0; inputVersion = savedVersion = 0; }
      offset = Date.now() - value.serverNow;
      session = value;
      if (now() >= webSessionDeadline(value, latest())) logout();
      else schedule();
    };
    async function check() {
      if (disposed || loggingOut || desktop) return;
      if (session && now() >= webSessionDeadline(session, latest())) { logout(); return; }
      if (checking) return;
      checking = true;
      // Keep the deadline armed even while a slow request is in flight.
      schedule();
      try {
        const response = await fetch(WEB_SESSION_ENDPOINT, { credentials: 'same-origin', cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
        if (response.status === 401) { logout(); return; }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.kind === 'desktop') { desktop = true; clearTimeout(timer); return; }
        if (!isWebSessionState(data.session)) throw new Error();
        accept(data.session);
      } catch {
        if (session && now() >= webSessionDeadline(session, latest())) logout();
        else schedule(true);
      } finally { checking = false; }
    }
    async function flush() {
      clearTimeout(flushTimer); flushTimer = undefined;
      if (!session || posting || disposed || loggingOut || desktop || inputVersion === savedVersion) return;
      if (now() >= webSessionDeadline(session, latest())) { void check(); return; }
      const version = inputVersion;
      const elapsedMs = Math.max(0, now() - latestInput);
      if (elapsedMs > 60_000) return;
      posting = true; lastPost = Date.now();
      try {
        const response = await fetch(WEB_SESSION_ENDPOINT, { method: 'POST', credentials: 'same-origin',
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ elapsedMs }) });
        if (response.status === 401) { logout(); return; }
        if (!response.ok) throw new Error();
        const data = await response.json();
        savedVersion = version;
        if (!isWebSessionState(data.session)) throw new Error();
        accept(data.session);
      } catch { schedule(true); }
      finally {
        posting = false;
        if (!disposed && !loggingOut && inputVersion !== savedVersion && !document.hidden)
          flushTimer = setTimeout(() => { void flush(); }, WEB_ACTIVITY_INTERVAL_MS);
      }
    }
    const record = (event: Event) => {
      if (!session || disposed || desktop || loggingOut || document.hidden || !isWebUserActivity(event)) return;
      // Checking comes before recording: returning after expiry is never activity.
      if (now() >= webSessionDeadline(session, latest())) { void check(); return; }
      latestInput = now(); inputVersion++;
      if (Date.now() - lastLocalWrite >= 1000) flushLocal();
      if (Date.now() - lastPost >= WEB_ACTIVITY_INTERVAL_MS) void flush();
      else flushTimer ??= setTimeout(() => { flushLocal(); void flush(); }, WEB_ACTIVITY_INTERVAL_MS - (Date.now() - lastPost));
    };
    const hide = () => {
      flushLocal();
      if (!session || desktop || loggingOut || inputVersion === savedVersion) return;
      const elapsedMs = Math.max(0, now() - latestInput);
      if (elapsedMs <= 60_000 && typeof navigator.sendBeacon === 'function') {
        try {
          if (!navigator.sendBeacon(WEB_SESSION_ENDPOINT, new Blob([JSON.stringify({ elapsedMs })], { type: 'application/json' }))) void flush();
        } catch { void flush(); }
      } else void flush();
    };
    const resume = () => { if (!document.hidden) void check(); };
    const visibility = () => { if (document.hidden) hide(); else resume(); };
    void check();
    ACTIVITY_EVENTS.forEach(event => window.addEventListener(event, record, { passive: true }));
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    window.addEventListener(WEB_SESSION_POLICY_CHANGED, resume);
    return () => {
      hide(); disposed = true; controller.abort(); clearTimeout(timer); clearTimeout(flushTimer);
      ACTIVITY_EVENTS.forEach(event => window.removeEventListener(event, record));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener(WEB_SESSION_POLICY_CHANGED, resume);
    };
  }, [isUserSignedIn, userId]);
  return null;
}
