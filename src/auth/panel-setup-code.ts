import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { withPostgresTransaction } from '@/platforms/postgres';
import { hasSuperAdmin } from './users';

let setupCodeLogged: string | undefined;

async function panelSetupCode() {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || await hasSuperAdmin()) return null;
  const nonce = await withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 19)');
    await client.query(`CREATE TABLE IF NOT EXISTS auth_panel_setup (
      id boolean PRIMARY KEY DEFAULT true CHECK (id), nonce text NOT NULL
    )`);
    await client.query('INSERT INTO auth_panel_setup (nonce) VALUES ($1) ON CONFLICT DO NOTHING',
      [randomBytes(32).toString('base64url')]);
    const { rows } = await client.query<{ nonce: string }>('SELECT nonce FROM auth_panel_setup WHERE id');
    return rows[0]?.nonce;
  });
  return nonce ? createHmac('sha256', secret).update('media-panel-first-owner\0').update(nonce).digest('base64url').slice(0, 22) : null;
}

export async function announcePanelSetupCode() {
  const code = await panelSetupCode();
  if (code && code !== setupCodeLogged) {
    setupCodeLogged = code;
    console.info(`Media Panel setup OTP: ${code}`);
  }
}

export async function verifyPanelSetupCode(value: string) {
  if (!/^[a-zA-Z0-9_-]{22}$/.test(value)) return false;
  const code = await panelSetupCode();
  return Boolean(code && timingSafeEqual(Buffer.from(value), Buffer.from(code)));
}
