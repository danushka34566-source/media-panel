import { query, withPostgresTransaction } from '@/platforms/postgres';
import { workerAdministrator, WorkerAccessError } from '@/processing/github/security';
import { ensureManagedWorkers, workerInventory, type Account, type SavedRepository } from '@/processing/github/store';
import { discoverRepositories, github, githubToken, repoPath, synchronizeRepository } from '@/processing/github/client';
import { reconcileManagedWorkers } from '@/processing/github/pool';
import { ACTIVE_STATES } from '@/processing/github/policy';
import { after } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 300;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  try { return json(await workerInventory(await workerAdministrator())); }
  catch (error) { return json({ error: error instanceof WorkerAccessError ? error.message :
    'Worker accounts are temporarily unavailable. Check the database connection and retry.' }, error instanceof WorkerAccessError ? error.status : 503); }
}

export async function POST(request: Request) {
  try {
    const owner = await workerAdministrator(request, true);
    await ensureManagedWorkers();
    if (Number(request.headers.get('content-length') ?? 0) > 4096) return json({ error: 'Request is too large.' }, 413);
    const text = await request.text();
    if (text.length > 4096) return json({ error: 'Request is too large.' }, 413);
    const data = JSON.parse(text);
    if (data.action === 'reconcile') {
      await reconcileManagedWorkers();
      return json(await workerInventory(owner));
    }
    const account = (await query<Account>('SELECT * FROM nileframe_github_accounts WHERE id=$1 AND owner=$2', [String(data.account ?? ''), owner])).rows[0];
    if (!account) return json({ error: 'GitHub account was not found.' }, 404);
    switch (data.action) {
      case 'configure': {
        if (!Number.isInteger(data.limit) || data.limit < 1 || data.limit > 5 || typeof data.enabled !== 'boolean') return json({ error: 'Choose a worker limit from 1 through 5.' }, 400);
        await query('UPDATE nileframe_github_accounts SET enabled=$2,worker_limit=$3 WHERE id=$1', [account.id, data.enabled, data.limit]);
        if (!data.enabled) await query('UPDATE nileframe_github_runs SET state=\'draining\' WHERE account_id=$1 AND state=ANY($2)', [account.id, ACTIVE_STATES]);
        else await query(`WITH ranked AS (SELECT id,row_number() OVER(ORDER BY busy DESC,created_at,id) AS position
          FROM nileframe_github_runs WHERE account_id=$1 AND state=ANY($2)) UPDATE nileframe_github_runs
          SET state='draining' WHERE id IN(SELECT id FROM ranked WHERE position>$3)`, [account.id, ACTIVE_STATES, data.limit]);
        break;
      }
      case 'discover': {
        const found = await discoverRepositories(account, data.fork === true);
        if (found.complete) {
          for (const repo of found.repositories.filter(repo => repo.enabled)) await synchronizeRepository(account, repo);
          if (found.repositories.some(repo => repo.enabled)) await query('UPDATE nileframe_github_accounts SET provision_state=\'ready\',error=NULL WHERE id=$1', [account.id]);
        }
        break;
      }
      case 'sync': {
        const repo = (await query<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE id=$1 AND account_id=$2', [String(data.repository ?? ''), account.id])).rows[0];
        if (!repo) return json({ error: 'Repository was not found. Discover repositories first.' }, 404);
        await synchronizeRepository(account, repo);
        break;
      }
      case 'repository': {
        if (typeof data.enabled !== 'boolean') return json({ error: 'Invalid repository selection.' }, 400);
        await query('UPDATE nileframe_github_repositories SET enabled=$3 WHERE id=$1 AND account_id=$2', [String(data.repository ?? ''), account.id, data.enabled]);
        if (data.enabled) await query('UPDATE nileframe_github_accounts SET provision_state=\'sync\' WHERE id=$1', [account.id]);
        break;
      }
      case 'drain':
      case 'cancel': {
        const run = (await query<{ id: string; github_run_id: string | null; repository_id: string }>(
          'SELECT id,github_run_id,repository_id FROM nileframe_github_runs WHERE id=$1 AND account_id=$2 AND state=ANY($3)',
          [String(data.run ?? ''), account.id, ACTIVE_STATES])).rows[0];
        if (!run) return json({ error: 'Active run was not found.' }, 404);
        if (data.action === 'cancel') {
          if (!run.github_run_id) return json({ error: 'GitHub has not confirmed this dispatch. Reconcile before cancelling.' }, 409);
          const token = await githubToken(account);
          const repo = await github<any>(token, `/repositories/${run.repository_id}`);
          if (String(repo.owner.id) !== account.id) throw new Error('Repository ownership changed.');
          await github(token, `${repoPath(repo.full_name)}/actions/runs/${run.github_run_id}/cancel`, { method: 'POST' });
        }
        await query('UPDATE nileframe_github_runs SET state=\'draining\' WHERE id=$1', [run.id]);
        break;
      }
      case 'disconnect': {
        await withPostgresTransaction(async client => {
          await client.query('SELECT id FROM nileframe_github_accounts WHERE id=$1 FOR UPDATE', [account.id]);
          const active = await client.query('SELECT id FROM nileframe_github_runs WHERE account_id=$1 AND state=ANY($2)', [account.id, ACTIVE_STATES]);
          if (active.rowCount) throw new Error('Disable this account, wait for its runs to finish, then disconnect it.');
          await client.query('UPDATE nileframe_processor_devices SET revoked_at=now() WHERE id IN (SELECT id FROM nileframe_github_runs WHERE account_id=$1)', [account.id]);
          await client.query('DELETE FROM nileframe_github_runs WHERE account_id=$1', [account.id]);
          await client.query('DELETE FROM nileframe_github_repositories WHERE account_id=$1', [account.id]);
          await client.query('DELETE FROM nileframe_github_accounts WHERE id=$1', [account.id]);
        });
        break;
      }
      default: return json({ error: 'Unknown worker action.' }, 400);
    }
    after(async () => {
      const { wakeManagedWorkers } = await import('@/processing/github/pool');
      await wakeManagedWorkers().catch(() => undefined);
    });
    return json(await workerInventory(owner));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const safe = /^(GitHub|Repository|Fork |Publish |Disable |Too many|Account |Required |Configure |Invalid |Request origin|Administrator|A registered|Cannot |Update )/.test(message);
    return json({ error: safe ? message.slice(0, 400) : 'Worker operation failed. Check the account, OAuth permissions and database connection.' }, error instanceof WorkerAccessError ? error.status : 409);
  }
}
