import 'server-only';
import { randomUUID } from 'node:crypto';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { getProcessingTransport, processingRequest, supportsProcessorDevices } from '../transport';
import { ensureManagedWorkers, type Account, type ManagedRun, type SavedRepository } from './store';
import { github, githubToken, repoPath, GithubRequestError, synchronizeRepository, discoverRepositories } from './client';
import { ACTIVE_STATES, availableSlots, WORKFLOW, SOURCE_ID } from './policy';
import { managedPanelOrigin } from './security';
import { githubOAuthSettings } from './configuration';

type RemoteRun = { id: number; status: string; conclusion: string | null; display_title: string;
  html_url: string; head_sha: string; run_attempt: number; path: string };

async function recordRun(run: ManagedRun, match: RemoteRun, state: string, conclusion = match.conclusion) {
  await withPostgresTransaction(async client => {
    await client.query(`UPDATE nileframe_github_runs SET github_run_id=$2,
      state=CASE WHEN state='draining' AND $3<>'completed' THEN 'draining' ELSE $3 END,conclusion=$4,url=$5,
      credential_hash=CASE WHEN $3='completed' THEN NULL ELSE credential_hash END,
      credential_receipt=CASE WHEN $3='completed' THEN NULL ELSE credential_receipt END,
      completed_at=CASE WHEN $3='completed' THEN now() ELSE NULL END WHERE id=$1`,
    [run.id, String(match.id), state, conclusion, match.html_url]);
    if (state !== 'completed') return;
    await client.query('UPDATE nileframe_processor_devices SET revoked_at=now() WHERE id=$1', [run.id]);
    // GitHub has positively confirmed the process is gone. Requeue only its
    // unfinished exact assignments, independent of unrelated metadata writes.
    await client.query(`UPDATE media m SET transcode_status='pending',updated_at=now(),
      transcode_error='GitHub processor ended; queued for another runner'
      WHERE transcode_status='processing' AND EXISTS(SELECT 1 FROM nileframe_processor_assignments a
        WHERE a.media_id=m.id AND a.device_id=$1)`, [run.id]);
    await client.query('DELETE FROM nileframe_processor_assignments WHERE device_id=$1', [run.id]);
    if (conclusion !== 'success' && conclusion !== 'cancelled') await client.query(`UPDATE nileframe_github_accounts
      SET backoff_until=now()+make_interval(mins=>LEAST(60,power(2,LEAST(failure_count,6))::integer)),failure_count=failure_count+1,
        error='A processor failed. Automatic retries are backing off; inspect its Actions logs.' WHERE id=$1`, [run.account_id]);
  });
}

async function listRuns(token: string, repository: string) {
  const runs: RemoteRun[] = [];
  // Read all recent runs, not just one page. No slot is freed after a partial API read.
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  for (let page = 1; page <= 20; page++) {
    const result = await github<{ total_count: number; workflow_runs: RemoteRun[] }>(token,
      `${repoPath(repository)}/actions/runs?per_page=100&page=${page}&created=${encodeURIComponent('>=' + since)}`);
    runs.push(...result.workflow_runs.filter(run => /(?:^|\/)(managed-processor|backend-processor)\.yml(?:@.*)?$/.test(run.path)));
    if (page * 100 >= result.total_count) break;
    if (page === 20) throw new Error('Too many recent workflow runs to reconcile safely. New dispatch is paused.');
  }
  // Queued/environment-waiting runs can be older than a day and still use a slot.
  for (const status of ['queued', 'in_progress', 'waiting', 'requested', 'pending']) {
    for (let page = 1; page <= 20; page++) {
      const result = await github<{ total_count: number; workflow_runs: RemoteRun[] }>(token,
        `${repoPath(repository)}/actions/runs?per_page=100&page=${page}&status=${status}`);
      for (const run of result.workflow_runs) if (/(?:^|\/)(managed-processor|backend-processor)\.yml(?:@.*)?$/.test(run.path) && !runs.some(saved => saved.id === run.id)) runs.push(run);
      if (page * 100 >= result.total_count) break;
      if (page === 20) throw new Error('Too many active workflow runs to reconcile safely.');
    }
  }
  return runs;
}

export async function reconcileAccount(account: Account, dispatchAllowed = true) {
  let demand = 0;
  const lease = randomUUID();
  const acquired = await query(`UPDATE nileframe_github_accounts SET lease_token=$2,lease_until=now()+interval '4 minutes'
    WHERE id=$1 AND (lease_until IS NULL OR lease_until<now()) RETURNING id`, [account.id, lease]);
  if (!acquired.rowCount) return;
  try {
    const ownerAllowed = Boolean((await query('SELECT id FROM auth_users WHERE id=$1 AND status=\'active\' AND role IN (\'admin\',\'superadmin\')', [account.owner])).rowCount);
    if (!ownerAllowed) {
      await query('UPDATE nileframe_github_accounts SET enabled=false,provision_state=\'needs_owner\' WHERE id=$1', [account.id]);
      await query('UPDATE nileframe_github_runs SET state=\'draining\' WHERE account_id=$1 AND state=ANY($2)', [account.id, ACTIVE_STATES]);
      account = { ...account, enabled: false };
    }
    const token = await githubToken(account);
    await query(`UPDATE nileframe_github_runs SET state='rejected',completed_at=now(),conclusion='dispatch_not_attempted'
      WHERE account_id=$1 AND dispatch_attempted_at IS NULL AND github_run_id IS NULL
        AND state IN ('reserved','draining') AND created_at<now()-interval '4 minutes'`, [account.id]);
    const provision = (await query<{ provision_state: string }>('SELECT provision_state FROM nileframe_github_accounts WHERE id=$1', [account.id])).rows[0];
    let setupComplete = true;
    if (ownerAllowed && ['pending', 'discovering'].includes(provision?.provision_state)) {
      const discovered = await discoverRepositories(account, true);
      if (!discovered.complete) { setupComplete = false; demand = 0; }
    }
    if (ownerAllowed && setupComplete && ['pending', 'discovering', 'sync'].includes(provision?.provision_state)) {
      const setup = (await query<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE account_id=$1 AND enabled', [account.id])).rows;
      for (const repo of setup) await synchronizeRepository(account, repo);
      await query('UPDATE nileframe_github_accounts SET provision_state=$2 WHERE id=$1', [account.id, setup.length ? 'ready' : 'needs_choice']);
    }
    const repos = (await query<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE account_id=$1 ORDER BY id', [account.id])).rows;
    const active = (await query<ManagedRun>('SELECT * FROM nileframe_github_runs WHERE account_id=$1 AND state=ANY($2)', [account.id, ACTIVE_STATES])).rows;
    let external = 0;
    for (const repo of repos) {
      // Numeric identity survives rename and catches transfers before dispatch.
      const current = await github<any>(token, `/repositories/${repo.id}`);
      if (String(current.owner.id) !== account.id) throw new Error('A registered repository changed owner. Review the account before dispatching.');
      await query(`UPDATE nileframe_github_repositories SET full_name=$2,branch=$3,
        ready_sha=CASE WHEN branch=$3 THEN ready_sha ELSE NULL END WHERE id=$1`, [repo.id, current.full_name, current.default_branch]);
      repo.full_name = current.full_name;
      if (repo.branch !== current.default_branch) repo.ready_sha = null;
      repo.branch = current.default_branch;
      // Unsynchronized copies can still have manually started legacy processors.
      // Include their runs even when the repository is disabled for dispatch.
      const remote = await listRuns(token, repo.full_name);
      const matched = new Set<number>();
      for (const run of active.filter(run => run.repository_id === repo.id)) {
        let match = remote.find(item => String(item.id) === run.github_run_id || item.display_title === `Nileframe processor ${run.id}`);
        if (!match && run.github_run_id) match = await github<RemoteRun>(token, `${repoPath(repo.full_name)}/actions/runs/${run.github_run_id}`);
        if (!match) continue; // A lost dispatch response consumes a slot until positively reconciled.
        matched.add(match.id);
        if (match.head_sha !== run.sha) {
          if (match.status !== 'completed') await github(token, `${repoPath(repo.full_name)}/actions/runs/${match.id}/cancel`, { method: 'POST' });
          await recordRun(run, match, match.status === 'completed' ? 'completed' : 'draining', 'unexpected_commit');
          await query('UPDATE nileframe_processor_devices SET revoked_at=now() WHERE id=$1', [run.id]);
          throw new Error('Repository changed during dispatch. The unexpected run was cancelled; synchronize before retrying.');
        }
        const state = match.status === 'completed' ? 'completed' : run.state === 'draining' ? 'draining' :
          match.status === 'in_progress' ? 'in_progress' : 'queued';
        await recordRun(run, match, state);
      }
      external += remote.filter(item => item.status !== 'completed' && !matched.has(item.id)).length;
    }
    await query('UPDATE nileframe_github_accounts SET external_active=$2 WHERE id=$1 AND lease_token=$3', [account.id, external, lease]);
    let sourceSha: string | undefined;
    if (account.enabled && setupComplete && dispatchAllowed) {
      demand = await readManagedDemand();
      if (demand > 0 && repos.some(repo => repo.enabled)) {
        const source = await github<any>(token, `/repositories/${SOURCE_ID}`);
        sourceSha = (await github<any>(token, `${repoPath(source.full_name)}/commits/${encodeURIComponent(source.default_branch)}`)).sha;
        for (const repo of repos.filter(repo => repo.enabled)) {
          const head = await github<any>(token, `${repoPath(repo.full_name)}/git/ref/heads/${encodeURIComponent(repo.branch)}`);
          if (head.object.sha !== repo.ready_sha || repo.source_sha !== sourceSha) {
            await synchronizeRepository(account, repo);
            Object.assign(repo, (await query<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE id=$1', [repo.id])).rows[0]);
          }
        }
        // Provisioning and GitHub reconciliation can be slow. Do not dispatch
        // against the queue snapshot from before those network operations.
        demand = await readManagedDemand();
      }
    }
    // One outstanding startup reservation already serves one pending file. Busy
    // runners serve claimed files; they do not subtract from the pending queue.
    const panelOrigin = demand > 0 ? await managedPanelOrigin() : '';
    const reserved = await withPostgresTransaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(731642,19)');
      const locked = (await client.query<Account & { lease_token: string; backoff_until: Date | null }>(
        'SELECT * FROM nileframe_github_accounts WHERE id=$1 FOR UPDATE', [account.id])).rows[0];
      if (!locked || locked.lease_token !== lease) return [];
      const running = (await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM nileframe_github_runs WHERE account_id=$1 AND state=ANY($2)', [account.id, ACTIVE_STATES])).rows[0].count;
      const warming = (await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM nileframe_github_runs
        WHERE state IN ('reserved','uncertain','queued','in_progress') AND NOT busy AND claim_until>now()`, [])).rows[0].count;
      const selected = repos.filter(repo => repo.enabled && repo.ready_sha && repo.source_sha === sourceSha);
      const count = locked.enabled && (!locked.backoff_until || new Date(locked.backoff_until).getTime() <= Date.now()) && selected.length ? Math.min(Math.max(0, demand - warming),
        availableSlots(locked.worker_limit, running + external)) : 0;
      const result: ManagedRun[] = [];
      for (let i = 0; i < count; i++) {
        const repo = selected[i % selected.length];
        const id = randomUUID();
        const row = await client.query<ManagedRun>(`INSERT INTO nileframe_github_runs
          (id,account_id,repository_id,repository_name,branch,sha,state) VALUES($1,$2,$3,$4,$5,$6,'reserved') RETURNING *`,
        [id, account.id, repo.id, repo.full_name, repo.branch, repo.ready_sha]);
        result.push(row.rows[0]);
      }
      return result;
    });
    let dispatchError: unknown;
    for (const run of reserved) {
      // Fence before the irreversible network call. A timeout never releases capacity.
      const valid = await query(`UPDATE nileframe_github_runs SET state='uncertain',dispatch_attempted_at=now() WHERE id=$1 AND state='reserved' AND EXISTS(
        SELECT 1 FROM nileframe_github_accounts WHERE id=$2 AND lease_token=$3 AND lease_until>now() AND enabled)
        RETURNING id`, [run.id, account.id, lease]);
      if (!valid.rowCount) {
        await query('UPDATE nileframe_github_runs SET state=\'rejected\',completed_at=now() WHERE id=$1 AND github_run_id IS NULL AND state IN (\'reserved\',\'draining\')', [run.id]);
        continue;
      }
      try {
        await github(token, `${repoPath(run.repository_name)}/actions/workflows/${WORKFLOW}/dispatches`, {
          method: 'POST', body: JSON.stringify({ ref: run.branch, inputs: { reservation: run.id, panel_url: panelOrigin } }),
        });
      } catch (error) {
        if (error instanceof GithubRequestError && error.status >= 400 && error.status < 500) {
          await query('UPDATE nileframe_github_runs SET state=\'rejected\',completed_at=now() WHERE id=$1 AND github_run_id IS NULL', [run.id]);
        }
        dispatchError = error;
      }
    }
    if (dispatchError) throw dispatchError;
    await query('UPDATE nileframe_github_accounts SET error=CASE WHEN backoff_until>now() THEN error ELSE NULL END,checked_at=now() WHERE id=$1 AND lease_token=$2', [account.id, lease]);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'GitHub reconciliation failed.';
    await query('UPDATE nileframe_github_accounts SET error=$2,checked_at=now() WHERE id=$1 AND lease_token=$3', [account.id, message.slice(0, 400), lease]);
  } finally {
    await query('UPDATE nileframe_github_accounts SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2', [account.id, lease]);
  }
}

async function readManagedDemand() {
  const transport = await getProcessingTransport();
  if (!transport.ready || !transport.settings.orchestratorEnabled) return 0;
  if (!await supportsProcessorDevices(transport, true)) throw new Error('Update the separate orchestrator before enabling managed GitHub processors.');
  const response = await processingRequest(transport, '/status', { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('Cannot inspect the live processing queue. New dispatch is paused.');
  const status = await response.json();
  const pending = Number(status.managedPending ?? status.pending ?? 0);
  const registrations = transport.settings.registrationEnabled && transport.settings.processorRegistrationEnabled ? Number(status.managedRegistrations ?? status.registrationQueue?.detected ?? 0) : 0;
  if (!Number.isSafeInteger(pending) || pending < 0 || !Number.isSafeInteger(registrations) || registrations < 0) throw new Error('Invalid live queue counts');
  return Math.min(1000, (transport.settings.videoProcessingEnabled ? pending : 0) + registrations);
}

export async function reconcileManagedWorkers() {
  await ensureManagedWorkers();
  const oauth = await githubOAuthSettings();
  const configured = Boolean(oauth.clientId && oauth.clientSecret);
  let queueError: unknown;
  if (configured) try { await readManagedDemand(); } catch (error) { queueError = error; }
  const accounts = (await query<Account>(`SELECT * FROM nileframe_github_accounts a WHERE
    ($2 AND (provision_state IN ('pending','discovering','sync') OR enabled)) OR EXISTS(
    SELECT 1 FROM nileframe_github_runs r WHERE r.account_id=a.id AND r.state=ANY($1)) ORDER BY id`, [ACTIVE_STATES, configured])).rows;
  for (const account of accounts) await reconcileAccount(account, configured && !queueError);
  if (queueError) throw queueError;
}

export async function wakeManagedWorkers() {
  await ensureManagedWorkers();
  const acquired = await query(`INSERT INTO nileframe_github_pool(id,next_tick) VALUES(true,now()+interval '30 seconds')
    ON CONFLICT(id) DO UPDATE SET next_tick=EXCLUDED.next_tick WHERE nileframe_github_pool.next_tick<=now() RETURNING id`);
  if (acquired.rowCount) await reconcileManagedWorkers();
}

const registry = globalThis as typeof globalThis & { __nileframeGithubPool?: ReturnType<typeof setInterval> };
export function scheduleManagedWorkers() {
  if (registry.__nileframeGithubPool || process.env.NILEFRAME_IS_BUILD === '1' || process.env.NEXT_PHASE === 'phase-production-build' ||
      process.env.NILEFRAME_GITHUB_SCHEDULER === '0') return;
  const tick = () => { void wakeManagedWorkers().catch(() => console.warn('Managed worker reconciliation will retry.')); };
  registry.__nileframeGithubPool = setInterval(tick, 60_000);
  registry.__nileframeGithubPool.unref();
  tick();
}
