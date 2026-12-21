export const SOURCE_ID = '1331389790';
export const SOURCE = 'iamnadith/nileframe';
export const WORKFLOW = 'managed-processor.yml';
export const ACTIVE_STATES = ['reserved', 'uncertain', 'queued', 'in_progress', 'draining'];

export type Repository = { id: number; full_name: string; default_branch: string;
  owner: { id: number }; fork?: boolean; parent?: { id: number }; source?: { id: number } };
export function isRelatedRepository(repo: Repository, account: string) {
  return String(repo.owner.id) === account && [repo.id, repo.parent?.id, repo.source?.id]
    .some(id => String(id) === SOURCE_ID);
}

export function availableSlots(limit: number, occupied: number) {
  if (![limit, occupied].every(Number.isSafeInteger) || limit < 1 || limit > 5 ||
      occupied < 0) throw new Error('Invalid worker capacity');
  return Math.max(0, limit - occupied);
}

export function claimsAllowed(run: { state: string; enabled: boolean; claim_until: string | Date }, now = Date.now()) {
  return run.enabled && run.state === 'in_progress' && new Date(run.claim_until).getTime() > now;
}

export function assertWorkflowIdentity(claims: Record<string, unknown>, run: {
  repository_id: string; repository_name: string; branch: string; sha: string;
  github_run_id: string | null; attempt: string | null; start_before: string | Date;
  account_id: string;
}) {
  if (claims.repository_id !== run.repository_id || claims.repository !== run.repository_name ||
      claims.repository_owner_id !== run.account_id || claims.actor_id !== run.account_id ||
      claims.ref !== `refs/heads/${run.branch}` || claims.sha !== run.sha ||
      claims.workflow_ref !== `${run.repository_name}/.github/workflows/${WORKFLOW}@refs/heads/${run.branch}` ||
      claims.event_name !== 'workflow_dispatch' || claims.run_attempt !== '1' ||
      !/^\d+$/.test(String(claims.run_id)) ||
      (run.github_run_id !== null && run.github_run_id !== claims.run_id) ||
      (run.attempt !== null && run.attempt !== claims.run_attempt) ||
      (!run.github_run_id && new Date(run.start_before).getTime() <= Date.now())) {
    throw new Error('Workflow identity does not match the reserved run');
  }
}
