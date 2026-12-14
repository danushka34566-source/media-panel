import { ensureAuthTables } from '@/auth/users';
import { getSiteAccessSettingsForAuthorization } from '@/auth/site-access';
import { withPostgresTransaction } from '@/platforms/postgres';
import { getAccessBootstrapConfig } from './config';
import { getAccessConfig } from './enrollment';
import { accessRequest, readConnectorEnrollment } from './request';
import { ensureConnectorSettingsTable, getConnectorSettings } from './settings';

let sequenceReady: Promise<unknown> | undefined;

const ensureSnapshotSequence = () => sequenceReady ??= withPostgresTransaction(async client => {
  await client.query('SELECT pg_advisory_xact_lock(731642, 2)');
  await client.query('CREATE SEQUENCE IF NOT EXISTS nileframe_access_snapshot_revision');
}).catch(error => {
  sequenceReady = undefined;
  throw error;
});

async function captureSnapshot(retry?: { issued: string; remote: string }, includePasskeys = false) {
  const { loginVerificationRequired } = await getSiteAccessSettingsForAuthorization();
  return withPostgresTransaction(async client => {
    const lock = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_xact_lock(731642, 2) AS acquired',
    );
    if (!lock.rows[0]?.acquired) return null;
    if (retry) {
      // A newer capture already owns reconciliation. Never give the older snapshot a new revision.
      const { rows: [sequence] } = await client.query<{ last_value: string }>(
        'SELECT last_value FROM nileframe_access_snapshot_revision',
      );
      if (BigInt(sequence.last_value) !== BigInt(retry.issued)) return null;
      await client.query(
        "SELECT setval('nileframe_access_snapshot_revision', greatest(last_value, $1::bigint)) FROM nileframe_access_snapshot_revision",
        [retry.remote],
      );
    }

    const { syncEnabled } = await getConnectorSettings(client);
    const users = syncEnabled ? await client.query(`
        SELECT id AS local_id, name, first_name, last_name, username, email, email_verified, role, status,
          CASE WHEN google_linked AND email_verified THEN google_sub END AS google_subject,
          array_remove(ARRAY[
            CASE WHEN password_hash IS NOT NULL THEN 'Password' END,
            CASE WHEN google_linked THEN 'Google' END,
            CASE WHEN email_verified THEN 'Email' END,
            CASE WHEN mobile_verified THEN 'SMS' END,
            CASE WHEN totp_enabled THEN 'Authenticator' END
            ,CASE WHEN $2::boolean AND EXISTS (SELECT 1 FROM auth_passkeys WHERE user_id=auth_users.id) THEN 'Passkey' END
          ], NULL) AS methods,
          (two_factor_enabled OR $1::boolean) AS mfa_required
        FROM auth_users ORDER BY id LIMIT 20001
      `, [loginVerificationRequired,includePasskeys]) : { rows: [] };
    if (users.rows.length > 20_000) {
      throw new Error('The connected installation exceeds the 20,000-account sync limit.');
    }
    const { rows: [{ revision }] } = await client.query<{ revision: string }>(
      "SELECT nextval('nileframe_access_snapshot_revision') AS revision",
    );
    return { revision, available: syncEnabled, members: users.rows };
  });
}

export async function syncAccessMembership() {
  const config = await getAccessConfig();
  if (!config) return 'disabled';
  const enrollment = await readConnectorEnrollment(config);
  if (!enrollment.enabled) return 'paused-by-dashboard';
  const includePasskeys = Array.isArray(enrollment.authMethods) && enrollment.authMethods.includes('Passkey');
  await (await import('@/auth/passkeys')).ensurePasskeyTables();
  await Promise.all([ensureAuthTables(), ensureSnapshotSequence(), ensureConnectorSettingsTable()]);

  // Release the database connection before the outbound request. A lost reply cannot reuse a revision.
  let snapshot = await captureSnapshot(undefined,includePasskeys);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!snapshot) return 'busy';
    const response = await accessRequest(config, 'sync', { origin: config.panel, ...snapshot });
    if (!response.ok) throw new Error(`Nileframe Access sync failed (${response.status}).`);
    const result = await response.json() as { ok?: boolean; stale?: boolean; revision?: string };
    if (result.ok === true && !result.stale && result.revision === snapshot.revision) {
      return snapshot.available ? 'synced' : 'paused';
    }
    if (result.ok !== true || !result.stale || !result.revision ||
        !/^[1-9]\d{0,17}$/.test(result.revision) || attempt > 0) break;
    snapshot = await captureSnapshot({ issued: snapshot.revision, remote: result.revision },includePasskeys);
  }
  throw new Error('Nileframe Access snapshot revision needs reconciliation.');
}

export function scheduleAccessSync() {
  if (!getAccessBootstrapConfig()) return;
  const runtime = globalThis as typeof globalThis & { nileframeAccessSyncScheduled?: boolean };
  if (runtime.nileframeAccessSyncScheduled) return;
  runtime.nileframeAccessSyncScheduled = true;
  let retryDelay = 0;
  async function run() {
    try {
      await syncAccessMembership();
      retryDelay = 0;
    } catch (error) {
      console.warn('Nileframe Access membership sync failed', error instanceof Error ? error.message : 'Unknown error');
      retryDelay = retryDelay === 0 ? 15_000 : Math.min(retryDelay * 2, 300_000);
    } finally {
      setTimeout(run, retryDelay || 60_000).unref();
    }
  }
  setTimeout(run, 3000).unref();
}
