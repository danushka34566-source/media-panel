import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { query } from '@/platforms/postgres';
import { ensureManagedWorkers } from '@/processing/github/store';
import { managedPanelOrigin, workerAdministrator } from '@/processing/github/security';
import { githubOAuthSettings } from '@/processing/github/configuration';

export async function GET() {
  try {
    const owner = await workerAdministrator();
    const oauth = await githubOAuthSettings();
    const origin = await managedPanelOrigin(oauth);
    if (!oauth.clientId || !oauth.clientSecret) throw new Error('Configure GitHub OAuth first.');
    await ensureManagedWorkers();
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    await query('DELETE FROM nileframe_github_oauth WHERE expires_at<now() OR owner=$1', [owner]);
    await query('INSERT INTO nileframe_github_oauth(state_hash,owner,verifier) VALUES($1,$2,$3)',
      [createHash('sha256').update(state).digest('hex'), owner, verifier]);
    (await cookies()).set('nileframe-worker-oauth', state, { httpOnly: true, secure: origin.startsWith('https:'),
      sameSite: 'lax', path: '/api/workers/github', maxAge: 600 });
    const authorize = new URL('https://github.com/login/oauth/authorize');
    authorize.search = new URLSearchParams({ client_id: oauth.clientId,
      redirect_uri: `${origin}/api/workers/github/callback`, scope: 'repo workflow read:user admin:repo_hook', state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      prompt: 'select_account' }).toString();
    return Response.redirect(authorize);
  } catch {
    return Response.json({ error: 'Cannot connect GitHub. Sign in as an administrator and check the OAuth and panel URL configuration.' }, { status: 403 });
  }
}
