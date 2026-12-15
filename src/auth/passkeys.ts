import 'server-only';
import type { PoolClient } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from 'simplewebauthn-server';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureAuthTables, type AppUser } from './users';
import { MAX_PASSKEYS, type UserPasskey } from './passkey-types';

export class PasskeyError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type RelyingParty = { origin: string; rpId: string; name: string };
type StoredKey = {
  id: string; user_id: string; credential_id: string; public_key: Buffer;
  counter: string | number; transports: string[]; rp_id: string;
};
type Challenge = {
  id: string; challenge: string; user_id: string | null; origin: string; rp_id: string;
};
let ready: Promise<void> | undefined;
export function ensurePasskeyTables() {
  ready ??= ensureAuthTables().then(() => withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(731642, 9)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS auth_passkeys (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
        slot SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 3),
        name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
        rp_id TEXT NOT NULL,
        credential_id TEXT NOT NULL CHECK (octet_length(credential_id) BETWEEN 1 AND 2048),
        public_key BYTEA NOT NULL,
        counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
        transports JSONB NOT NULL DEFAULT '[]',
        device_type TEXT NOT NULL,
        backed_up BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_used_at TIMESTAMPTZ,
        UNIQUE (user_id, slot),
        UNIQUE (rp_id, credential_id)
      );
      CREATE TABLE IF NOT EXISTS auth_passkey_challenges (
        id UUID PRIMARY KEY,
        binding_hash TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK (purpose IN ('registration','authentication')),
        user_id UUID REFERENCES auth_users(id) ON DELETE CASCADE,
        challenge TEXT NOT NULL,
        origin TEXT NOT NULL,
        rp_id TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_passkey_challenges_binding_idx
        ON auth_passkey_challenges(binding_hash);
      CREATE INDEX IF NOT EXISTS auth_passkey_challenges_expiry_idx
        ON auth_passkey_challenges(expires_at);
      CREATE TABLE IF NOT EXISTS auth_passkey_limits (
        binding_hash TEXT PRIMARY KEY,
        requests INTEGER NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_passkey_limits_expiry_idx ON auth_passkey_limits(expires_at);
      ALTER TABLE auth_passkeys ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_passkey_challenges ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_passkey_limits ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON auth_passkeys,auth_passkey_challenges,auth_passkey_limits FROM PUBLIC;
      DO $privacy$ DECLARE account_role TEXT; BEGIN
        FOREACH account_role IN ARRAY ARRAY['anon','authenticated'] LOOP
          IF EXISTS (SELECT FROM pg_roles WHERE rolname=account_role) THEN
            EXECUTE format('REVOKE ALL ON auth_passkeys,auth_passkey_challenges,auth_passkey_limits FROM %I',account_role);
          END IF;
        END LOOP;
      END $privacy$;
    `);
  })).catch(error => { ready = undefined; throw error; });
  return ready;
}
const bindingHash = (binding: string) => createHash('sha256').update(binding).digest('hex');
const userHandle = (id: string) => createHash('sha256').update(`passkey-user:${id}`).digest();
const failVerification = () => new PasskeyError(400, 'Could not verify this passkey. Please try again.');
const requireActive = async (client: Parameters<Parameters<typeof withPostgresTransaction>[0]>[0], userId: string) => {
  const { rowCount } = await client.query("SELECT id FROM auth_users WHERE id=$1 AND status='active' FOR UPDATE", [userId]);
  if (!rowCount) throw new PasskeyError(401, 'Sign in again to continue.');
};
const descriptor = (row: Record<string, unknown>): UserPasskey => ({
  id: String(row.id), name: String(row.name), rpId: String(row.rp_id),
  createdAt: new Date(row.created_at as string).toISOString(),
  lastUsedAt: row.last_used_at ? new Date(row.last_used_at as string).toISOString() : null,
});
export async function getUserPasskeys(userId: string, client?: Pick<PoolClient, 'query'>): Promise<UserPasskey[]> {
  if (!client) await ensurePasskeyTables();
  const { rows } = await (client ?? { query }).query(`SELECT id,name,rp_id,created_at,last_used_at FROM auth_passkeys WHERE user_id=$1 ORDER BY slot`, [userId]);
  return rows.map(descriptor);
}
export async function limitPasskeyRequests(binding: string) {
  await ensurePasskeyTables();
  const { rows: [row] } = await query<{ requests: number }>(`
    INSERT INTO auth_passkey_limits(binding_hash,requests,expires_at)
    VALUES ($1,1,now()+interval '1 minute')
    ON CONFLICT (binding_hash) DO UPDATE SET
      requests=CASE WHEN auth_passkey_limits.expires_at<=now() THEN 1 ELSE auth_passkey_limits.requests+1 END,
      expires_at=CASE WHEN auth_passkey_limits.expires_at<=now() THEN now()+interval '1 minute' ELSE auth_passkey_limits.expires_at END
    RETURNING requests
  `, [bindingHash(binding)]);
  if (row.requests > 20) throw new PasskeyError(429, 'Too many passkey requests. Wait a minute and try again.');
}
async function rememberChallenge(binding: string, purpose: string, challenge: string, rp: RelyingParty, userId?: string) {
  await ensurePasskeyTables();
  const id = randomUUID();
  await withPostgresTransaction(async client => {
    await client.query('DELETE FROM auth_passkey_challenges WHERE expires_at<=now()');
    await client.query("DELETE FROM auth_passkey_limits WHERE expires_at<=now()-interval '5 minutes'");
    await client.query(`INSERT INTO auth_passkey_challenges(id,binding_hash,purpose,user_id,challenge,origin,rp_id,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,now()+interval '5 minutes')`,
    [id,bindingHash(binding),purpose,userId ?? null,challenge,rp.origin,rp.rpId]);
  });
  return id;
}
async function takeChallenge(id: string, binding: string, purpose: string, rp: RelyingParty, expectedUser?: string, client?: Pick<PoolClient, 'query'>) {
  if (!client) await ensurePasskeyTables();
  const { rows: [row] } = await (client ?? { query }).query<Challenge>(`
    DELETE FROM auth_passkey_challenges WHERE id=$1 AND binding_hash=$2 AND purpose=$3
      AND origin=$4 AND rp_id=$5 AND expires_at>now()
      AND ($6::uuid IS NULL OR user_id=$6::uuid)
    RETURNING id,challenge,user_id,origin,rp_id
  `, [id,bindingHash(binding),purpose,rp.origin,rp.rpId,expectedUser ?? null]);
  if (!row) throw new PasskeyError(400, 'This passkey request expired or was already used. Please try again.');
  return row;
}
function rejectEmbeddedCeremony(response: RegistrationResponseJSON | AuthenticationResponseJSON) {
  try {
    const data = JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString('utf8'));
    if (data.crossOrigin === true) throw failVerification();
  } catch { throw failVerification(); }
}
export async function beginPasskeyRegistration(user: AppUser, binding: string, rp: RelyingParty) {
  const keys = await getUserPasskeys(user.id);
  if (keys.length >= MAX_PASSKEYS) throw new PasskeyError(409, 'You can add up to three passkeys. Remove one before adding another.');
  const { rows } = await query<StoredKey>('SELECT credential_id,transports FROM auth_passkeys WHERE user_id=$1 AND rp_id=$2', [user.id,rp.rpId]);
  const options = await generateRegistrationOptions({
    rpName: rp.name, rpID: rp.rpId, userName: user.email, userDisplayName: user.name,
    userID: userHandle(user.id), attestationType: 'none', supportedAlgorithmIDs: [-7,-257],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    excludeCredentials: rows.map(row => ({ id: row.credential_id, transports: row.transports })),
    timeout: 60000,
  });
  return { options, challengeId: await rememberChallenge(binding,'registration',options.challenge,rp,user.id) };
}
export async function finishPasskeyRegistration(userId: string, binding: string, rp: RelyingParty, input: {
  challengeId: string; response: RegistrationResponseJSON; name: string;
}, transactionClient?: PoolClient) {
  const challenge = await takeChallenge(input.challengeId,binding,'registration',rp,userId,transactionClient);
  rejectEmbeddedCeremony(input.response);
  let result;
  try {
    result = await verifyRegistrationResponse({ response: input.response, expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin, expectedRPID: rp.rpId, requireUserVerification: true,
      supportedAlgorithmIDs: [-7,-257] });
  } catch { throw failVerification(); }
  if (!result.verified || !result.registrationInfo.userVerified) throw failVerification();
  const info = result.registrationInfo;
  const transports = (info.credential.transports ?? []).filter(value => ['ble','cable','hybrid','internal','nfc','smart-card','usb'].includes(value));
  const finish = async (client: PoolClient) => {
    await requireActive(client,userId);
    const { rows: [slot] } = await client.query<{ slot: number }>(`
      SELECT slot FROM generate_series(1,3) slot
      WHERE slot NOT IN (SELECT slot FROM auth_passkeys WHERE user_id=$1) ORDER BY slot LIMIT 1
    `,[userId]);
    if (!slot) throw new PasskeyError(409, 'You can add up to three passkeys. Remove one before adding another.');
    try {
      const { rows: [row] } = await client.query(`
        INSERT INTO auth_passkeys(id,user_id,slot,name,rp_id,credential_id,public_key,counter,transports,device_type,backed_up)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)
        RETURNING id,name,rp_id,created_at,last_used_at
      `,[randomUUID(),userId,slot.slot,input.name,rp.rpId,info.credential.id,Buffer.from(info.credential.publicKey),
        info.credential.counter,JSON.stringify(transports),info.credentialDeviceType,info.credentialBackedUp]);
      return descriptor(row);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new PasskeyError(409, 'This passkey is already registered.');
      throw error;
    }
  };
  return transactionClient ? finish(transactionClient) : withPostgresTransaction(finish);
}
export async function beginPasskeyAuthentication(binding: string, rp: RelyingParty, expectedUser?: string) {
  await ensurePasskeyTables();
  const keys = expectedUser ? (await query<StoredKey>('SELECT credential_id,transports FROM auth_passkeys WHERE user_id=$1 AND rp_id=$2', [expectedUser,rp.rpId])).rows : undefined;
  if (keys && !keys.length) throw new PasskeyError(400, 'No passkey is registered for this account on this site. Use another sign-in method.');
  const options = await generateAuthenticationOptions({ rpID: rp.rpId, userVerification: 'required', timeout: 60000,
    ...(keys ? { allowCredentials: keys.map(row => ({ id: row.credential_id, transports: row.transports })) } : {}),
  });
  return { options, challengeId: await rememberChallenge(binding,'authentication',options.challenge,rp,expectedUser) };
}
export async function finishPasskeyAuthentication(binding: string, rp: RelyingParty, input: {
  challengeId: string; response: AuthenticationResponseJSON;
}) {
  const challenge = await takeChallenge(input.challengeId,binding,'authentication',rp);
  rejectEmbeddedCeremony(input.response);
  const { rows: [key] } = await query<StoredKey>('SELECT * FROM auth_passkeys WHERE rp_id=$1 AND credential_id=$2', [rp.rpId,input.response.id]);
  if (!key || (challenge.user_id && key.user_id !== challenge.user_id) ||
      input.response.response.userHandle !== userHandle(key.user_id).toString('base64url')) throw failVerification();
  let result;
  try {
    result = await verifyAuthenticationResponse({ response: input.response, expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin, expectedRPID: rp.rpId, requireUserVerification: true,
      credential: { id: key.credential_id, publicKey: Uint8Array.from(key.public_key), counter: Number(key.counter), transports: key.transports } });
  } catch { throw failVerification(); }
  if (!result.verified || !result.authenticationInfo.userVerified) throw failVerification();
  return withPostgresTransaction(async client => {
    await requireActive(client,key.user_id);
    const { rows: [current] } = await client.query<StoredKey>('SELECT * FROM auth_passkeys WHERE id=$1 FOR UPDATE', [key.id]);
    if (!current || current.credential_id !== key.credential_id ||
        !Buffer.from(current.public_key).equals(Buffer.from(key.public_key))) throw failVerification();
    const counter = result.authenticationInfo.newCounter;
    if ((Number(current.counter) > 0 || counter > 0) && counter <= Number(current.counter)) throw failVerification();
    await client.query('UPDATE auth_passkeys SET counter=$2,backed_up=$3,last_used_at=now() WHERE id=$1',
      [key.id,counter,result.authenticationInfo.credentialBackedUp]);
    return { userId: key.user_id, passkeyId: key.id };
  });
}
export async function renamePasskey(userId: string, id: string, name: string, transactionClient?: PoolClient) {
  if (!transactionClient) await ensurePasskeyTables();
  const finish = async (client: PoolClient) => {
    await requireActive(client,userId);
    const { rowCount } = await client.query('UPDATE auth_passkeys SET name=$3 WHERE id=$1 AND user_id=$2', [id,userId,name]);
    if (!rowCount) throw new PasskeyError(404, 'Passkey not found.');
  };
  return transactionClient ? finish(transactionClient) : withPostgresTransaction(finish);
}
export async function removePasskey(userId: string, id: string, transactionClient?: PoolClient) {
  if (!transactionClient) await ensurePasskeyTables();
  const finish = async (client: PoolClient) => {
    await requireActive(client,userId);
    const { rowCount } = await client.query('DELETE FROM auth_passkeys WHERE id=$1 AND user_id=$2', [id,userId]);
    if (!rowCount) throw new PasskeyError(404, 'Passkey not found.');
  };
  return transactionClient ? finish(transactionClient) : withPostgresTransaction(finish);
}
