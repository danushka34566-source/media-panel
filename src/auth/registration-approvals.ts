import 'server-only';

import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureAuthTables } from './users';
import { hasCapability } from './permissions';
import { REGISTRATION_POLICY_LOCK } from './registration-policy';

export type PendingRegistration = {
  id: string; name: string; email: string; googleLinked: boolean;
  emailVerified: boolean; createdAt: Date;
};
export type RegistrationReview = { users: PendingRegistration[]; total: number; reviewBefore: string };

export async function getPendingRegistrations(): Promise<RegistrationReview> {
  await ensureAuthTables();
  const { rows } = await query<{
    id: string; name: string; email: string; google_linked: boolean;
    email_verified: boolean; created_at: Date; total: string; review_before: string;
  }>(`SELECT id, name, email, google_linked, email_verified, created_at, count(*) OVER () AS total,
      to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS review_before
    FROM auth_users WHERE registration_approval='pending' AND role='user'
    ORDER BY created_at, id LIMIT 100`);
  return { total: Number(rows[0]?.total ?? 0), reviewBefore: rows[0]?.review_before ?? new Date().toISOString(), users: rows.map(row => ({
    id: row.id, name: row.name, email: row.email, googleLinked: row.google_linked,
    emailVerified: row.email_verified, createdAt: row.created_at,
  })) };
}

export async function reviewRegistrations(actorId: string, decision: 'approve' | 'reject', id?: string, before?: string) {
  await ensureAuthTables();
  return withPostgresTransaction(async client => {
    await client.query(REGISTRATION_POLICY_LOCK);
    // Recheck current authority under a row lock, including a demotion that
    // happened after the administrator opened the dialog.
    const { rows: [actor] } = await client.query<{ role: string, status: string }>(
      'SELECT role, status FROM auth_users WHERE id=$1 FOR SHARE', [actorId],
    );
    if (actor?.status !== 'active' || !hasCapability(actor.role, 'manage-users')) throw new Error('Unauthorized');
    const result = await client.query(`UPDATE auth_users
      SET registration_approval=$1, status=$2, login_verification_nonce=NULL, updated_at=now()
      WHERE role='user' AND registration_approval='pending'
        AND ($3::uuid IS NULL OR id=$3) AND ($4::timestamptz IS NULL OR created_at <= $4)`,
    [decision === 'approve' ? 'approved' : 'rejected', decision === 'approve' ? 'active' : 'disabled', id ?? null, before ?? null]);
    // Email ownership is deliberately untouched: approval cannot verify an email.
    return result.rowCount ?? 0;
  });
}
