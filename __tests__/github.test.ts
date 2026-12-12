import {
  getGitHubMeta,
  getGitHubPublicFork,
} from '@/platforms/github';
import {
  TEMPLATE_REPO_BRANCH,
  TEMPLATE_REPO_OWNER,
  TEMPLATE_REPO_NAME,
} from '@/app/config';

const api = 'https://api.github.com/repos';
const base = `${TEMPLATE_REPO_OWNER}/${TEMPLATE_REPO_NAME}`;
const forkOwner = 'fixture-user';
const fork = `${forkOwner}/${TEMPLATE_REPO_NAME}`;

beforeEach(() => {
  const responses = new Map<string, unknown>([
    [`${api}/${base}`, { fork: false }],
    [`${api}/${base}/compare/${TEMPLATE_REPO_BRANCH}...${TEMPLATE_REPO_OWNER}:${TEMPLATE_REPO_NAME}:main`, { behind_by: 0 }],
    [`${api}/${base}/forks`, [{ owner: { login: forkOwner }, name: TEMPLATE_REPO_NAME }]],
    [`${api}/${fork}`, { fork: true, source: { full_name: base } }],
    [`${api}/${base}/compare/${TEMPLATE_REPO_BRANCH}...${forkOwner}:${TEMPLATE_REPO_NAME}:main`, { behind_by: 3 }],
  ]);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async request => {
    const url = String(request);
    if (url.includes('gibberish')) { throw new TypeError('Invalid repository URL'); }
    return new Response(JSON.stringify(responses.get(url) ?? { message: 'Not Found' }));
  });
});

afterEach(() => { jest.restoreAllMocks(); });

describe('GitHub', () => {
  it('fetches base repo meta', async () => {
    const meta = await getGitHubMeta({
      owner: TEMPLATE_REPO_OWNER,
      repo: TEMPLATE_REPO_NAME,
    });
    expect(meta).toBeDefined();
    expect(meta.urlRepo).toBeDefined();
    expect(meta.isForkedFromBase).toEqual(false);
    expect(meta.isBehind).toEqual(false);
    expect(meta.isBaseRepo).toBe(true);
  });
  it('fetches fork meta', async () => {
    const fork = await getGitHubPublicFork();
    const metaFork = await getGitHubMeta(fork);
    expect(metaFork.isForkedFromBase).toEqual(true);
  });
  it('handles nonexistent repos', async () => {
    const meta = await getGitHubMeta({
      owner: 'nonexistent',
      repo: 'nonexistent',
    });
    expect(meta).toBeDefined();
    expect(meta.urlRepo).toBeDefined();
    expect(meta.isForkedFromBase).toEqual(false);
    expect(meta.isBehind).toBeUndefined();
  });
  it('handles fetch errors', async () => {
    const meta = await getGitHubMeta({
      owner: 'gibberish / / *',
      repo: 'bad text for a url.com',
    });
    expect(meta).toBeDefined();
    expect(meta.urlRepo).toBeDefined();
    expect(meta.didError).toBe(true);
    expect(meta.isForkedFromBase).toBeUndefined();
    expect(meta.isBehind).toBeUndefined();
  });
});
