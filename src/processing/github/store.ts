import 'server-only';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureProcessorDevices } from '@/access/processor-devices';
import { managedWorkerSchema } from './schema';
import { githubOAuthSettings } from './configuration';
import { managedPanelOrigin } from './security';

let ready: Promise<unknown> | undefined;
export function ensureManagedWorkers() {
  return ready ??= ensureProcessorDevices().then(() => withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 17)');
    await client.query(managedWorkerSchema);
  })).catch(error => { ready = undefined; throw error; });
}

export type Account = { id: string; owner: string; login: string; credential: string;
  enabled: boolean; worker_limit: number; error: string | null };
export type SavedRepository = { id: string; account_id: string; full_name: string;
  branch: string; enabled: boolean; ready_sha: string | null; source_sha?: string | null };
export type ManagedRun = { id: string; account_id: string; repository_id: string; repository_name: string;
  branch: string; sha: string; state: string; github_run_id: string | null; attempt: string | null;
  start_before: Date; claim_until: Date; credential_receipt: string | null };

export async function workerInventory(owner: string) {
  await ensureManagedWorkers();
  const [accounts, repositories, runs, oauth] = await Promise.all([
    query('SELECT id,login,enabled,worker_limit,error,checked_at,provision_state,discovery_page,backoff_until,external_active FROM nileframe_github_accounts WHERE owner=$1 ORDER BY login', [owner]),
    query(`SELECT r.id,r.account_id,r.full_name,r.branch,r.enabled,r.ready_sha FROM nileframe_github_repositories r
      JOIN nileframe_github_accounts a ON a.id=r.account_id WHERE a.owner=$1 ORDER BY r.full_name`, [owner]),
    query(`SELECT r.id,r.account_id,r.repository_id,r.repository_name,r.state,r.github_run_id,r.conclusion,r.url,
      r.created_at,r.touched_at,r.busy,r.claim_until FROM nileframe_github_runs r
      JOIN nileframe_github_accounts a ON a.id=r.account_id WHERE a.owner=$1
      ORDER BY r.created_at DESC LIMIT 100`, [owner]),
    githubOAuthSettings(),
  ]);
  const origin = await managedPanelOrigin(oauth).catch(() => null);
  return { accounts: accounts.rows, repositories: repositories.rows, runs: runs.rows,
    callbackUrl: origin ? `${origin}/api/workers/github/callback` : null,
    oauthConfigured: Boolean(oauth.clientId && oauth.clientSecret && origin) };
}
