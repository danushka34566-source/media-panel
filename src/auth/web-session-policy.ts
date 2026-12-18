export const WEB_IDLE_DEFAULT_MINUTES = 20;
export const WEB_IDLE_MIN_MINUTES = 5;
export const WEB_IDLE_MAX_MINUTES = 30;
export const WEB_SESSION_MAX_AGE_SECONDS = 3 * 24 * 60 * 60;
export const WEB_ACTIVITY_INTERVAL_MS = 15_000;
export const WEB_SESSION_ENDPOINT = '/api/v1/account/session';
export const WEB_SESSION_POLICY_CHANGED = 'web-session-policy-changed';
export const isWebUserActivity = (event: Pick<Event, 'isTrusted'>) => event.isTrusted;

export type WebSessionState = {
  id: string;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  idleExpiresAt?: number;
  idleTimeoutMinutes: number;
  serverNow: number;
};
export const isWebSessionState = (value: unknown): value is WebSessionState => {
  if (!value || typeof value !== 'object') return false;
  const state = value as WebSessionState;
  return typeof state.id === 'string' && [state.createdAt, state.lastActivityAt, state.expiresAt, state.serverNow]
    .every(time => typeof time === 'number' && Number.isFinite(time) && time > 0) &&
    Number.isInteger(state.idleTimeoutMinutes) && state.idleTimeoutMinutes >= 5 && state.idleTimeoutMinutes <= 30 &&
    state.expiresAt >= state.createdAt && state.lastActivityAt >= state.createdAt &&
    (state.idleExpiresAt === undefined || Number.isFinite(state.idleExpiresAt) && state.idleExpiresAt > 0);
};
export const webSessionDeadline = (session: WebSessionState, activity = session.lastActivityAt) =>
  Math.min(session.expiresAt, activity > session.lastActivityAt
    ? activity + session.idleTimeoutMinutes * 60_000
    : session.idleExpiresAt ?? activity + session.idleTimeoutMinutes * 60_000);

export const isDesktopSessionRequest = (headers: Headers) =>
  /\bElectron\/[\d.]+\b/.test(headers.get('user-agent') ?? '') ||
  headers.get('x-nileframe-desktop') === '1';
