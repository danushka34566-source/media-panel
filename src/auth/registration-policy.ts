import type { PoolClient } from 'pg';
import { parseSiteAccessSettings } from './site-access-schema';

export const REGISTRATION_POLICY_LOCK = "SELECT pg_advisory_xact_lock(hashtext('media-panel'), hashtext('auth:registration-policy'))";
export class RegistrationClosedError extends Error {
  constructor() { super('New account registrations are disabled'); }
}
export class RegistrationApprovalPendingError extends Error {
  constructor() { super('Your account is awaiting administrator approval'); }
}
export class PendingRegistrationsError extends Error {
  constructor() { super('Review the pending registrations before turning approval off.'); }
}

// Read policy within the same transaction/lock as account creation. Cached
// settings cannot authorize a registration after an administrator closes it.
export async function readRegistrationPolicy(client: Pick<PoolClient, 'query'>) {
  const { rows } = await client.query<{ key: string, value: string }>(`
    SELECT key, value FROM site_access_configuration
    WHERE key IN ('newRegistrationsEnabled', 'registrationApprovalRequired')
  `);
  return parseSiteAccessSettings(Object.fromEntries(rows.map(row => [row.key, row.value])));
}
