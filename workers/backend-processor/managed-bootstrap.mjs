// No repository secrets: GitHub signs a short-lived identity for this exact run.
import { appendFile } from 'node:fs/promises';

const panel = new URL(process.env.PANEL_URL);
if (panel.protocol !== 'https:' || panel.origin !== process.env.PANEL_URL ||
    !/^[0-9a-f-]{36}$/.test(process.env.RESERVATION ?? '')) throw new Error('Invalid managed processor configuration');
const endpoint = `${panel.origin}/api/workers/claim?reservation=${process.env.RESERVATION}`;
const identityUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
identityUrl.searchParams.set('audience', endpoint);
const identity = await fetch(identityUrl, { signal: AbortSignal.timeout(20_000),
  headers: { Authorization: `Bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
if (!identity.ok) throw new Error(`GitHub identity request failed (${identity.status})`);
const { value } = await identity.json();
if (typeof value !== 'string') throw new Error('GitHub returned no identity');
console.log(`::add-mask::${value}`);
let result;
for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const response = await fetch(endpoint, { method: 'POST', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${value}` }, redirect: 'error' });
    if (!response.ok) throw new Error(`Panel rejected workflow identity (${response.status})`);
    result = await response.json();
    break;
  } catch (error) {
    if (attempt === 2) throw error;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
if (!/^[\w-]{43}$/.test(result.credential) || result.processorId !== process.env.RESERVATION) throw new Error('Invalid processor credential response');
console.log(`::add-mask::${result.credential}`);
await appendFile(process.env.GITHUB_ENV, `MEDIA_PANEL_BASE_URL=${panel.origin}\nBACKEND_PROCESSOR_SHARED_SECRET=${result.credential}\nBACKEND_PROCESSOR_ID=${result.processorId}\nNILEFRAME_MANAGED_PROCESSOR=1\nPROCESSOR_MAX_MINUTES=345\nPROCESSOR_IDLE_SECONDS=60\n`);
