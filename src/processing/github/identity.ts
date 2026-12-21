import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { verifyRunJwt } from './oidc';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { sealAccessData, unsealAccessData } from '@/access/enrollment';
import { ensureManagedWorkers, type ManagedRun } from './store';
import { assertWorkflowIdentity, claimsAllowed } from './policy';
import { managedPanelOrigin } from './security';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function exchangeRunIdentity(reservation: string, jwt: string) {
  if (!/^[0-9a-f-]{36}$/.test(reservation) || jwt.length > 16_000) throw new Error('Invalid workflow identity');
  const { payload } = await verifyRunJwt(jwt, `${await managedPanelOrigin()}/api/workers/claim?reservation=${reservation}`);
  await ensureManagedWorkers();
  return withPostgresTransaction(async client => {
    const run = (await client.query<ManagedRun & { owner: string; enabled: boolean }>(`SELECT r.*,a.owner,a.enabled FROM nileframe_github_runs r
      JOIN nileframe_github_accounts a ON a.id=r.account_id JOIN auth_users u ON u.id=a.owner
      WHERE r.id=$1 AND r.dispatch_attempted_at IS NOT NULL AND r.state IN ('reserved','uncertain','queued','in_progress') AND r.expires_at>now()
        AND u.status='active' AND u.role IN ('admin','superadmin') FOR UPDATE OF r,a`, [reservation])).rows[0];
    if (!run || !run.enabled) throw new Error('This worker reservation is no longer authorized');
    assertWorkflowIdentity(payload, run);
    let credential: string;
    if (run.credential_receipt) {
      const saved = unsealAccessData<{ run: string; credential: string }>(run.credential_receipt);
      if (saved.run !== run.id) throw new Error('Run credential identity mismatch');
      credential = saved.credential;
    } else {
      credential = randomBytes(32).toString('base64url');
      await client.query(`INSERT INTO nileframe_processor_devices(id,owner,credential_hash,name,expires_at)
        SELECT id,$2,$3,'GitHub Actions processor',expires_at FROM nileframe_github_runs WHERE id=$1`, [run.id, run.owner, digest(credential)]);
      await client.query(`UPDATE nileframe_github_runs SET credential_hash=$2,credential_receipt=$3,
        claim_until=now()+interval '340 minutes' WHERE id=$1`, [run.id, digest(credential), sealAccessData({ run: run.id, credential })]);
    }
    await client.query(`UPDATE nileframe_github_runs SET github_run_id=$2,attempt=$3,state='in_progress',touched_at=now(),
      url=$4 WHERE id=$1`, [run.id, String(payload.run_id), String(payload.run_attempt),
      `https://github.com/${run.repository_name}/actions/runs/${payload.run_id}`]);
    return { credential, processorId: run.id, maxMinutes: 345, idleSeconds: 60 };
  });
}

export async function authenticateManagedRun(credential: string) {
  if (!/^[\w-]{43}$/.test(credential)) return null;
  await ensureManagedWorkers();
  const { rows } = await query<{ id: string; owner: string; state: string; enabled: boolean; claim_until: Date }>(`
    SELECT r.id,a.owner,r.state,a.enabled,r.claim_until FROM nileframe_github_runs r
    JOIN nileframe_github_accounts a ON a.id=r.account_id JOIN auth_users u ON u.id=a.owner
    JOIN nileframe_processor_devices d ON d.id=r.id
    WHERE r.credential_hash=$1 AND r.expires_at>now() AND r.state IN ('queued','in_progress','draining')
      AND d.revoked_at IS NULL AND d.expires_at>now() AND u.status='active' AND u.role IN ('admin','superadmin')`, [digest(credential)]);
  if (!rows[0]) return null;
  await query('UPDATE nileframe_processor_devices SET touched_at=now() WHERE id=$1', [rows[0].id]);
  return { ...rows[0], managed: true as const, mayClaim: claimsAllowed(rows[0]) };
}

export async function touchManagedRun(id: string, busy: boolean) {
  await query('UPDATE nileframe_github_runs SET touched_at=now(),busy=$2 WHERE id=$1', [id, busy]);
}
