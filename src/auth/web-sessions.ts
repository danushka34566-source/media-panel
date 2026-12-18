import 'server-only';
import { randomUUID } from 'node:crypto';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { WEB_IDLE_DEFAULT_MINUTES, WEB_SESSION_MAX_AGE_SECONDS, type WebSessionState } from './web-session-policy';

let ready: Promise<void> | undefined;
export function ensureWebSessionTables() {
  // Sign-in/setup already creates auth_users. Avoid running all user-schema
  // DDL again on the indexed session-validation hot path.
  ready ??= withPostgresTransaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('media-panel'),hashtext('auth:web-sessions'))");
    await client.query(`
    CREATE TABLE IF NOT EXISTS auth_web_session_preferences (
      user_id UUID PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
      idle_timeout_minutes INTEGER NOT NULL CHECK (idle_timeout_minutes BETWEEN 5 AND 30)
    );
    CREATE TABLE IF NOT EXISTS auth_web_sessions (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      idle_expires_at TIMESTAMPTZ NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    DO $migration$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='auth_web_sessions'::regclass
          AND attname='idle_expires_at' AND attnotnull AND NOT attisdropped) THEN
        ALTER TABLE auth_web_sessions ADD COLUMN IF NOT EXISTS idle_expires_at TIMESTAMPTZ;
        UPDATE auth_web_sessions s SET idle_expires_at=LEAST(s.expires_at,s.last_activity_at+
          LEAST(COALESCE((SELECT idle_timeout_minutes FROM auth_web_session_preferences p WHERE p.user_id=s.user_id),20),20)*interval '1 minute')
          WHERE idle_expires_at IS NULL;
        ALTER TABLE auth_web_sessions ALTER COLUMN idle_expires_at SET NOT NULL;
      END IF;
    END $migration$;
    CREATE INDEX IF NOT EXISTS auth_web_sessions_expiry_idx ON auth_web_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS auth_web_sessions_user_idx ON auth_web_sessions(user_id);
    ALTER TABLE auth_web_sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE auth_web_session_preferences ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON auth_web_sessions,auth_web_session_preferences FROM PUBLIC;
    DO $privacy$ DECLARE account_role text; BEGIN
      FOREACH account_role IN ARRAY ARRAY['anon','authenticated'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=account_role) THEN
          EXECUTE format('REVOKE ALL ON auth_web_sessions,auth_web_session_preferences FROM %I',account_role);
        END IF;
      END LOOP;
    END $privacy$;
  `);
  }).then(() => undefined).catch(error => { ready = undefined; throw error; });
  return ready;
}
type Row = { id: string; created_at: Date; last_activity_at: Date; expires_at: Date; idle_expires_at: Date;
  idle_timeout_minutes: number; server_now: Date };
const state = (row: Row): WebSessionState => ({ id: row.id,
  createdAt: new Date(row.created_at).getTime(), lastActivityAt: new Date(row.last_activity_at).getTime(),
  expiresAt: new Date(row.expires_at).getTime(), idleTimeoutMinutes: row.idle_timeout_minutes,
  idleExpiresAt: new Date(row.idle_expires_at).getTime(),
  serverNow: new Date(row.server_now).getTime() });
// Transaction start time can predate a waited-on lock. Expiry always checks
// the current database clock, including after row/advisory lock contention.
const validSession = 's.expires_at > clock_timestamp() AND s.idle_expires_at > clock_timestamp()';
const lockUser = (client: { query: (sql: string, values: unknown[]) => Promise<unknown> }, userId: string) =>
  client.query("SELECT pg_advisory_xact_lock(hashtext('auth:web-session-user'),hashtext($1))", [userId]);

export async function getWebIdleTimeout(userId: string) {
  await ensureWebSessionTables();
  const { rows } = await query<{ idle_timeout_minutes: number }>(
    'SELECT idle_timeout_minutes FROM auth_web_session_preferences WHERE user_id=$1', [userId]);
  return rows[0]?.idle_timeout_minutes ?? WEB_IDLE_DEFAULT_MINUTES;
}
export async function createWebSession(userId: string) {
  await ensureWebSessionTables();
  // Bounded indexed cleanup; a busy deployment must not scan all old sessions on sign-in.
  await query(`DELETE FROM auth_web_sessions WHERE id IN (
    SELECT id FROM auth_web_sessions WHERE expires_at <= now() ORDER BY expires_at LIMIT 100
  )`);
  const id = randomUUID();
  await withPostgresTransaction(async client => {
    await lockUser(client, userId);
    await client.query(`INSERT INTO auth_web_sessions(id,user_id,created_at,last_activity_at,expires_at,idle_expires_at)
      VALUES($1,$2,statement_timestamp(),statement_timestamp(),statement_timestamp()+$3::int * interval '1 second',statement_timestamp()+COALESCE(
        (SELECT idle_timeout_minutes FROM auth_web_session_preferences WHERE user_id=$2),${WEB_IDLE_DEFAULT_MINUTES})*interval '1 minute')`,
    [id, userId, WEB_SESSION_MAX_AGE_SECONDS]);
  });
  return id;
}
export async function readWebSession(id: string, userId: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return undefined;
  await ensureWebSessionTables();
  const { rows } = await query<Row>(`SELECT s.*, COALESCE(p.idle_timeout_minutes,${WEB_IDLE_DEFAULT_MINUTES}) AS idle_timeout_minutes,
    clock_timestamp() AS server_now FROM auth_web_sessions s LEFT JOIN auth_web_session_preferences p ON p.user_id=s.user_id
    WHERE s.id=$1 AND s.user_id=$2 AND ${validSession}`, [id, userId]);
  return rows[0] ? state(rows[0]) : undefined;
}
export async function recordWebSessionActivity(id: string, userId: string, elapsedMs: number) {
  if (!Number.isInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > 60_000) return undefined;
  await ensureWebSessionTables();
  // The client can report how old its latest real input is, never a future timestamp.
  // Both expiry checks are atomic with the write, so an expired session cannot revive.
  return withPostgresTransaction(async client => {
    await lockUser(client, userId);
    const { rows } = await client.query<Row>(`UPDATE auth_web_sessions s SET last_activity_at=
      GREATEST(s.last_activity_at, statement_timestamp()-$3::int * interval '1 millisecond'),
      idle_expires_at=LEAST(s.expires_at,GREATEST(s.last_activity_at,statement_timestamp()-$3::int * interval '1 millisecond')+
        p.idle_timeout_minutes * interval '1 minute')
      FROM (SELECT COALESCE((SELECT idle_timeout_minutes FROM auth_web_session_preferences WHERE user_id=$2),
        ${WEB_IDLE_DEFAULT_MINUTES}) AS idle_timeout_minutes) p
      WHERE s.id=$1 AND s.user_id=$2 AND ${validSession}
      RETURNING s.*,p.idle_timeout_minutes,clock_timestamp() AS server_now`, [id, userId, elapsedMs]);
    return rows[0] ? state(rows[0]) : undefined;
  });
}
export async function setWebIdleTimeout(userId: string, minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 30) throw new Error('Choose between 5 and 30 minutes.');
  await ensureWebSessionTables();
  await withPostgresTransaction(async client => {
    await lockUser(client, userId);
    await client.query(`INSERT INTO auth_web_session_preferences(user_id,idle_timeout_minutes) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET idle_timeout_minutes=excluded.idle_timeout_minutes`, [userId, minutes]);
    // Expired records stay expired even when the account later chooses a longer timeout.
    await client.query(`UPDATE auth_web_sessions s SET idle_expires_at=
      LEAST(s.expires_at,s.last_activity_at+$2::int * interval '1 minute')
      WHERE s.user_id=$1 AND ${validSession}`, [userId, minutes]);
  });
}
export async function revokeWebSession(id: string, userId: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return;
  await ensureWebSessionTables();
  await query('DELETE FROM auth_web_sessions WHERE id=$1 AND user_id=$2', [id, userId]);
}
