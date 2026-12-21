import { assertWorkflowIdentity, availableSlots, claimsAllowed, isRelatedRepository, SOURCE_ID } from './policy';
const run = { repository_id: '11', repository_name: 'owner/renamed', branch: 'main', sha: 'a'.repeat(40),
  github_run_id: null, attempt: null, start_before: new Date(Date.now() + 60000), account_id: '22' };
const identity = { repository_id: '11', repository: 'owner/renamed', ref: 'refs/heads/main', sha: run.sha,
  workflow_ref: 'owner/renamed/.github/workflows/managed-processor.yml@refs/heads/main', event_name: 'workflow_dispatch',
  run_attempt: '1', run_id: '123', repository_owner_id: '22', actor_id: '22' };
it('discovers renamed forks by immutable ancestry and rejects collaborator-owned copies', () => {
  expect(isRelatedRepository({ id: 12, full_name: 'a/random', default_branch: 'main', owner: { id: 22 }, source: { id: Number(SOURCE_ID) } }, '22')).toBe(true);
  expect(isRelatedRepository({ id: 12, full_name: 'a/nileframe', default_branch: 'main', owner: { id: 23 }, source: { id: Number(SOURCE_ID) } }, '22')).toBe(false);
  expect(isRelatedRepository({ id: 12, full_name: 'a/nileframe', default_branch: 'main', owner: { id: 22 } }, '22')).toBe(false);
});
it('preserves the five-run limit including unknown external capacity and lowered limits', () => {
  expect(availableSlots(5, 5)).toBe(0);
  expect(availableSlots(2, 5)).toBe(0);
  expect(availableSlots(5, 2)).toBe(3);
  expect(() => availableSlots(6, 0)).toThrow();
});
it('accepts only the exact reserved workflow identity', () => { expect(() => assertWorkflowIdentity(identity, run)).not.toThrow(); });
it.each(['repository_id', 'repository', 'ref', 'sha', 'workflow_ref', 'event_name', 'run_attempt', 'repository_owner_id', 'actor_id'])(
  'rejects a changed %s', key => { expect(() => assertWorkflowIdentity({ ...identity, [key]: 'wrong' }, run)).toThrow(); });
it('rejects a stale reservation and another run attempting to reuse it', () => {
  expect(() => assertWorkflowIdentity(identity, { ...run, start_before: new Date(0) })).toThrow();
  expect(() => assertWorkflowIdentity(identity, { ...run, github_run_id: '999', attempt: '1' })).toThrow();
});
it('drains disabled accounts and expiring or draining runs without authorizing new claims', () => {
  const active = { state: 'in_progress', enabled: true, claim_until: new Date(Date.now() + 10000) };
  expect(claimsAllowed(active)).toBe(true);
  expect(claimsAllowed({ ...active, enabled: false })).toBe(false);
  expect(claimsAllowed({ ...active, state: 'draining' })).toBe(false);
  expect(claimsAllowed({ ...active, claim_until: new Date(0) })).toBe(false);
});
