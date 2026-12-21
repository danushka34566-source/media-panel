import 'server-only';
import { sealAccessData, unsealAccessData } from '@/access/enrollment';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import type { Account, SavedRepository } from './store';
import { isRelatedRepository, SOURCE_ID, WORKFLOW, type Repository } from './policy';
import { githubOAuthSettings } from './configuration';

type Credential = { purpose: 'github-workers'; account: string; token: string;
  refresh?: string; expires?: number };
export function encryptGithubCredential(id: string, value: Omit<Credential, 'purpose' | 'account'>) {
  return sealAccessData({ ...value, purpose: 'github-workers', account: id });
}
export async function githubToken(account: Account) {
  // Row lock also fences rotating refresh tokens when multiple hosts reconcile.
  return withPostgresTransaction(async client => {
    const { rows } = await client.query<Account>('SELECT * FROM nileframe_github_accounts WHERE id=$1 FOR UPDATE', [account.id]);
    const saved = rows[0];
    if (!saved) throw new Error('GitHub account was disconnected');
    const credential = unsealAccessData<Credential>(saved.credential);
    if (credential.purpose !== 'github-workers' || credential.account !== account.id) throw new Error('GitHub credential identity mismatch');
    if (!credential.expires || credential.expires > Date.now() + 120_000) return credential.token;
    if (!credential.refresh) throw new Error('GitHub authorization expired. Reconnect the account.');
    const tokens = await exchangeGithubToken({ grant_type: 'refresh_token', refresh_token: credential.refresh });
    const next = { ...tokenValues(tokens), refresh: tokens.refresh_token ?? credential.refresh };
    await client.query('UPDATE nileframe_github_accounts SET credential=$2 WHERE id=$1', [account.id,
      encryptGithubCredential(account.id, next)]);
    return next.token;
  });
}

export async function exchangeGithubToken(values: Record<string, string>) {
  const oauth = await githubOAuthSettings();
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: oauth.clientId,
      client_secret: oauth.clientSecret, ...values }), signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok || typeof result.access_token !== 'string') throw new Error('GitHub authorization failed. Reconnect the account.');
  return result as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}
export function tokenValues(result: Awaited<ReturnType<typeof exchangeGithubToken>>) {
  return { token: result.access_token, refresh: result.refresh_token,
    expires: result.expires_in ? Date.now() + result.expires_in * 1000 : undefined };
}

export class GithubRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function github<T = any>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid GitHub API path');
  const response = await fetch(`https://api.github.com${path}`, { ...init, cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Nileframe-Workers',
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers } });
  if (!response.ok) {
    if (response.status === 401) throw new GithubRequestError(401, 'GitHub authorization was revoked. Reconnect this account.');
    if (response.status === 403 || response.status === 429) throw new GithubRequestError(response.status, 'GitHub denied the request. Check repo/workflow scopes, organization SSO, Actions policy and rate limits.');
    throw new GithubRequestError(response.status, `GitHub API request failed (HTTP ${response.status}).`);
  }
  return response.status === 204 ? undefined as T : await response.json();
}
export const repoPath = (name: string) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error('Invalid GitHub repository name');
  return `/repos/${name}`;
};


async function withWorkerSetup<T>(callback: (execute: typeof query) => Promise<T>) {
  return withPostgresTransaction(async client => {
    const lock = await client.query<{ acquired: boolean }>('SELECT pg_try_advisory_xact_lock(731642,21) AS acquired');
    if (!lock.rows[0].acquired) throw new Error('Repository setup is already running. Retry shortly.');
    const keepalive = setInterval(() => { void client.query('SELECT 1').catch(() => undefined); }, 20_000);
    keepalive.unref();
    try {
      const execute: typeof query = (text, values = []) => client.query(text, values);
      return await callback(execute);
    } finally { clearInterval(keepalive); }
  });
}

export async function discoverRepositories(account: Account, fork = false) {
  const token = await githubToken(account);
  return withWorkerSetup(async execute => {
    const identity = await github<{ id: number; login: string }>(token, '/user');
    if (String(identity.id) !== account.id) throw new Error('GitHub authorization belongs to another account. Reconnect it.');
    await execute('UPDATE nileframe_github_accounts SET login=$2 WHERE id=$1', [account.id, identity.login]);
    let saved = (await execute<Account & { discovery_generation: string | null; discovery_page: number;
      discovery_first: boolean; fork_if_missing: boolean }>('SELECT * FROM nileframe_github_accounts WHERE id=$1', [account.id])).rows[0];
    if (!saved) throw new Error('Account was disconnected.');
    if (!saved.discovery_generation) {
      saved = (await execute<typeof saved>(`UPDATE nileframe_github_accounts SET discovery_generation=gen_random_uuid(),discovery_page=1,
      discovery_first=NOT EXISTS(SELECT 1 FROM nileframe_github_repositories WHERE account_id=$1),
      provision_state='discovering',fork_if_missing=$2 WHERE id=$1 RETURNING *`, [account.id, fork])).rows[0];
    } else if (fork) {
      await execute('UPDATE nileframe_github_accounts SET fork_if_missing=true WHERE id=$1', [account.id]);
      saved.fork_if_missing = true;
    }
    const list = await github<Repository[]>(token, `/user/repos?affiliation=owner&per_page=20&page=${saved.discovery_page}`);
    for (const candidate of list) {
      if (String(candidate.owner.id) !== account.id) continue;
      const detail = candidate.fork ? await github<Repository>(token, `/repositories/${candidate.id}`) : candidate;
      let related = isRelatedRepository(detail, account.id);
      if (!related && !candidate.fork) {
        try {
          const marker = await github<{ content: string }>(token, `${repoPath(candidate.full_name)}/contents/.nileframe-project.json`);
          if (typeof marker.content === 'string' && marker.content.length < 16_000) {
            try {
              const project = JSON.parse(Buffer.from(marker.content, 'base64').toString());
              related = project?.version === 1 && project?.project === 'nileframe' && project?.sourceRepositoryId === SOURCE_ID;
            } catch { related = false; }
          }
        } catch (error) {
          if (!(error instanceof GithubRequestError && error.status === 404)) throw error;
        }
      }
      if (!related) continue;
      await execute(`INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,seen_generation)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET full_name=EXCLUDED.full_name,branch=EXCLUDED.branch,
      seen_generation=EXCLUDED.seen_generation,
      ready_sha=CASE WHEN nileframe_github_repositories.branch=EXCLUDED.branch THEN nileframe_github_repositories.ready_sha ELSE NULL END,
      updated_at=now() WHERE nileframe_github_repositories.account_id=EXCLUDED.account_id`,
      [String(detail.id), account.id, detail.full_name, detail.default_branch, saved.discovery_generation]);
    }
    if (list.length === 20) {
      await execute('UPDATE nileframe_github_accounts SET discovery_page=discovery_page+1 WHERE id=$1', [account.id]);
      return { complete: false, repositories: [] as SavedRepository[] };
    }
    let found = (await execute<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE account_id=$1 AND seen_generation=$2',
      [account.id, saved.discovery_generation])).rows;
    if (!found.length && saved.fork_if_missing) {
      const source = await github<Repository>(token, `/repositories/${SOURCE_ID}`);
      const baseName = source.full_name.split('/')[1];
      let created: Repository | undefined;
      for (let index = 0; index < 5 && !created; index++) {
        const name = index === 0 ? baseName : `${baseName.slice(0, 60)}-copy-${account.id}-${index}`;
        try {
          const existing = await github<Repository>(token, repoPath(`${identity.login}/${name}`));
          if (isRelatedRepository(existing, account.id)) created = existing;
        // A same-named unrelated repository is preserved; try a distinct name.
        } catch (error) {
          if (!(error instanceof GithubRequestError && error.status === 404)) throw error;
          created = await github<Repository>(token, `${repoPath(source.full_name)}/forks`, {
            method: 'POST', body: JSON.stringify({ default_branch_only: true, name }),
          });
        }
      }
      if (!created) throw new Error('Repository names are occupied. Rename an unused copy or choose an existing compatible repository.');
      if (String(created.owner.id) !== account.id) throw new Error('Fork owner did not match the connected account');
      await execute(`INSERT INTO nileframe_github_repositories(id,account_id,full_name,branch,seen_generation) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(id) DO UPDATE SET seen_generation=EXCLUDED.seen_generation WHERE nileframe_github_repositories.account_id=EXCLUDED.account_id`,
      [String(created.id), account.id, created.full_name, created.default_branch, saved.discovery_generation]);
      found = (await execute<SavedRepository>('SELECT * FROM nileframe_github_repositories WHERE account_id=$1 AND seen_generation=$2',
        [account.id, saved.discovery_generation])).rows;
    }
    await execute('UPDATE nileframe_github_repositories SET enabled=false,ready_sha=NULL WHERE account_id=$1 AND seen_generation IS DISTINCT FROM $2::uuid',
      [account.id, saved.discovery_generation]);
    if (saved.discovery_first && found.length === 1) {
      await execute('UPDATE nileframe_github_repositories SET enabled=true WHERE id=$1', [found[0].id]);
      found[0].enabled = true;
    }
    await execute(`UPDATE nileframe_github_accounts SET discovery_generation=NULL,discovery_page=1,
    provision_state=$2 WHERE id=$1`, [account.id, found.some(repo => repo.enabled) ? 'sync' : 'needs_choice']);
    return { complete: true, repositories: found };
  });
}

export async function synchronizeRepository(account: Account, repo: SavedRepository) {
  const token = await githubToken(account);
  return withWorkerSetup(async execute => {
    const target = await github<Repository>(token, `/repositories/${repo.id}`);
    if (String(target.owner.id) !== account.id) throw new Error('Repository ownership changed; reconnect and review it.');
    const source = await github<Repository>(token, `/repositories/${SOURCE_ID}`);
    const sourceBase = repoPath(source.full_name);
    const base = repoPath(target.full_name);
    const branch = target.default_branch;
    const sourceCommit = await github<any>(token, `${sourceBase}/commits/${encodeURIComponent(source.default_branch)}`);
    let sha = sourceCommit.sha as string;
    if (repo.id !== SOURCE_ID) {
      const current = await github<any>(token, `${base}/git/ref/heads/${encodeURIComponent(branch)}`);
      const targetCommit = await github<any>(token, `${base}/git/commits/${current.object.sha}`);
      const targetTree = await github<any>(token, `${base}/git/trees/${targetCommit.tree.sha}?recursive=1`);
      const sourceTree = await github<any>(token, `${sourceBase}/git/trees/${sourceCommit.commit.tree.sha}?recursive=1`);
      if (targetTree.truncated || sourceTree.truncated) throw new Error('Repository tree is incomplete. Cannot safely synchronize.');
      const managedPath = (path: string) => path === '.nileframe-project.json' || path === `.github/workflows/${WORKFLOW}` ||
      (path.startsWith('workers/backend-processor/') && !/(^|\/)(\.env(?:\..*)?|node_modules|dist)(\/|$)/.test(path));
      const files = sourceTree.tree.filter((entry: any) => entry.type === 'blob' && managedPath(entry.path));
      if (!files.some((entry: any) => entry.path === `.github/workflows/${WORKFLOW}`)) throw new Error('Publish the managed processor workflow to the canonical repository first.');
      const existing = new Map<string, string>(targetTree.tree.map((entry: any) => [entry.path, entry.sha]));
      const changes = [];
      for (const file of files) {
        if (existing.get(file.path) === file.sha) continue;
        const blob = await github<any>(token, `${sourceBase}/git/blobs/${file.sha}`);
        const copy = await github<any>(token, `${base}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: blob.content, encoding: 'base64' }) });
        changes.push({ path: file.path, mode: file.mode, type: 'blob', sha: copy.sha });
      }
      const paths = new Set(files.map((file: any) => file.path));
      for (const file of targetTree.tree) if (file.type === 'blob' && managedPath(file.path) && !paths.has(file.path)) {
        changes.push({ path: file.path, mode: file.mode, type: 'blob', sha: null });
      }
      sha = current.object.sha;
      if (changes.length) {
        const tree = await github<any>(token, `${base}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: targetTree.sha, tree: changes }) });
        const commit = await github<any>(token, `${base}/git/commits`, { method: 'POST',
          body: JSON.stringify({ message: 'Update Nileframe managed processor', tree: tree.sha, parents: [sha] }) });
        await github(token, `${base}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
        sha = commit.sha;
      }
    }
    await github(token, `${base}/actions/workflows/${WORKFLOW}/enable`, { method: 'PUT' });
    const oauth = await githubOAuthSettings();
    if (oauth.webhookSecret) {
      const { managedPanelOrigin } = await import('./security');
      const hookUrl = `${await managedPanelOrigin(oauth)}/api/workers/github/webhook`;
      const hooks = await github<any[]>(token, `${base}/hooks?per_page=100`);
      if (hooks.length === 100) throw new Error('Repository has too many webhooks to configure safely.');
      const owned = hooks.find(hook => hook.config?.url === hookUrl);
      await github(token, `${base}/hooks${owned ? '/' + owned.id : ''}`, { method: owned ? 'PATCH' : 'POST',
        body: JSON.stringify({ name: 'web', active: true, events: ['workflow_run'], config: {
          url: hookUrl, content_type: 'json', insecure_ssl: '0', secret: oauth.webhookSecret,
        } }) });
    }
    await execute('UPDATE nileframe_github_repositories SET full_name=$2,branch=$3,ready_sha=$4,source_sha=$5,updated_at=now() WHERE id=$1', [repo.id, target.full_name, branch, sha, sourceCommit.sha]);
    await execute('UPDATE nileframe_github_accounts SET failure_count=0,backoff_until=NULL,error=NULL WHERE id=$1', [account.id]);
  });
}
