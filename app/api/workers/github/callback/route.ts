import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureManagedWorkers } from '@/processing/github/store';
import { managedPanelOrigin, workerAdministrator } from '@/processing/github/security';
import { encryptGithubCredential, exchangeGithubToken, github, tokenValues } from '@/processing/github/client';
import { after } from 'next/server';
import { reconcileManagedWorkers } from '@/processing/github/pool';

export async function GET(request: Request) {
  let origin: string;
  try { origin = await managedPanelOrigin(); }
  catch { return Response.json({ error: 'The configured Panel URL is unavailable. Check Settings and retry.' }, { status: 503 }); }
  let result = 'connected';
  try {
    const owner = await workerAdministrator();
    await ensureManagedWorkers();
    const params = new URL(request.url).searchParams;
    const state = params.get('state');
    const jar = await cookies();
    const cookie = jar.get('nileframe-worker-oauth')?.value;
    jar.delete({ name: 'nileframe-worker-oauth', path: '/api/workers/github' });
    if (!state || state !== cookie || !params.get('code') || params.has('error')) throw new Error('OAuth state rejected');
    const saved = await query<{ verifier: string }>(`DELETE FROM nileframe_github_oauth
      WHERE state_hash=$1 AND owner=$2 AND expires_at>now() RETURNING verifier`, [createHash('sha256').update(state).digest('hex'), owner]);
    if (!saved.rows[0]) throw new Error('OAuth state expired');
    const tokens = await exchangeGithubToken({ code: params.get('code')!, code_verifier: saved.rows[0].verifier,
      redirect_uri: `${origin}/api/workers/github/callback` });
    const scopes = (tokens.scope ?? '').split(/[ ,]+/);
    if (!scopes.includes('repo') || !scopes.includes('workflow')) throw new Error('Required GitHub scopes were not granted');
    const user = await github<{ id: number; login: string }>(tokens.access_token, '/user');
    await withPostgresTransaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(731642,18)');
      const previous = await client.query<{ owner: string }>('SELECT owner FROM nileframe_github_accounts WHERE id=$1 FOR UPDATE', [String(user.id)]);
      if (previous.rows[0] && previous.rows[0].owner !== owner) throw new Error('Account is managed by another panel administrator');
      await client.query(`INSERT INTO nileframe_github_accounts(id,owner,login,credential) VALUES($1,$2,$3,$4)
        ON CONFLICT(id) DO UPDATE SET login=EXCLUDED.login,credential=EXCLUDED.credential,error=NULL,
        provision_state=CASE WHEN nileframe_github_accounts.provision_state='needs_owner' THEN 'pending' ELSE nileframe_github_accounts.provision_state END`,
      [String(user.id), owner, user.login, encryptGithubCredential(String(user.id), tokenValues(tokens))]);
    });
    after(() => reconcileManagedWorkers().catch(() => undefined));
  } catch {
    result = 'authorization_failed';
  }
  return Response.redirect(`${origin}/admin/workers?github=${result}`);
}
