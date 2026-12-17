import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { PoolClient } from 'pg';
import type { AuthenticationResponseJSON } from 'simplewebauthn-server';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { META_TITLE } from '@/app/config';
import {
  beginPasskeyAuthentication,
  finishPasskeyAuthentication,
  ensurePasskeyTables,
  getUserPasskeys,
  PasskeyError,
} from './passkeys';
import {
  completeProfileEmailChange,
  findUserByEmail,
  findUserById,
  isEmail,
  isUsername,
  isStrongPassword,
  markTotpCounterUsed,
  normalizeSriLankaMobile,
  sendSmsVerificationCode,
  updateUser,
  type AppUser,
} from './users';
import { sendAuthEmail } from './email-delivery';
import { buildVerificationEmail } from './VerificationEmail';
import {
  buildTotpUri,
  generateTotpSecret,
  verifyTotpCodeWithCounter,
} from './totp';
import {
  publicProfile,
  type ProfileSecurityState,
  type SecurityIntent,
  type SecurityMethod,
} from './profile-types';
import { isGoogleAuthConfigured } from './config';
import { runtimeConfiguration } from '@/configuration/runtime';

type RP = { origin: string; rpId: string; name: string };
type Grant = { hash: string; pending: string | null; verified: boolean };
type Pending = {
  secret?: string;
  target?: string;
  codeHash?: string;
  attempts?: number;
  sentAt?: number;
};
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const profileBinding = (binding: string, rp: RP) =>
  digest(rp.origin + ':' + binding);
const code = () => String(randomInt(0, 1000000)).padStart(6, '0');
const error = (message: string, status = 400): never => {
  throw new PasskeyError(status, message);
};
let ready: Promise<void> | undefined;

export function ensureProfileSecurityTables() {
  return (ready ??= ensurePasskeyTables()
    .then(() =>
      withPostgresTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(731642, 11)');
        await client.query(`
      CREATE TABLE IF NOT EXISTS auth_profile_verifications (
        id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
        binding_hash text NOT NULL, intent text NOT NULL, method text NOT NULL,
        snapshot_hash text NOT NULL, code_hash text, passkey_challenge text,
        delivered boolean NOT NULL DEFAULT false, attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_profile_verifications_user ON auth_profile_verifications(user_id,created_at);
      CREATE TABLE IF NOT EXISTS auth_profile_grants (
        hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
        binding_hash text NOT NULL, intent text NOT NULL, snapshot_hash text NOT NULL,
        pending text, verified boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL
      );
      ALTER TABLE auth_profile_grants ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
      CREATE INDEX IF NOT EXISTS auth_profile_grants_expiry ON auth_profile_grants(expires_at);
      CREATE INDEX IF NOT EXISTS auth_profile_verifications_expiry ON auth_profile_verifications(expires_at);
      CREATE TABLE IF NOT EXISTS auth_profile_limits (
        user_id uuid PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
        requests integer NOT NULL, expires_at timestamptz NOT NULL,
        email_sent_at timestamptz, sms_sent_at timestamptz
      );
      ALTER TABLE auth_profile_limits ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;
      ALTER TABLE auth_profile_limits ADD COLUMN IF NOT EXISTS sms_sent_at timestamptz;
      ALTER TABLE auth_profile_verifications ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_profile_grants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_profile_limits ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON auth_profile_verifications,auth_profile_grants,auth_profile_limits FROM PUBLIC;
      DO $privacy$ DECLARE account_role text; BEGIN
        FOREACH account_role IN ARRAY ARRAY['anon','authenticated'] LOOP
          IF EXISTS (SELECT FROM pg_roles WHERE rolname=account_role) THEN
            EXECUTE format('REVOKE ALL ON auth_profile_verifications,auth_profile_grants,auth_profile_limits FROM %I',account_role);
          END IF;
        END LOOP;
      END $privacy$;
    `);
      }),
    )
    .catch((cause) => {
      ready = undefined;
      throw cause;
    }));
}
const securityKey = (purpose: string) => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret)
    return error('Account security is temporarily unavailable.', 503);
  return Buffer.from(
    hkdfSync('sha256', secret, 'profile-security', purpose, 32),
  );
};
const sealKey = () => securityKey('pending-v1');
const hashCode = (scope: string, value: string) =>
  createHmac('sha256', securityKey('codes-v1'))
    .update(scope + ':' + value)
    .digest('hex');
function seal(value: Pending) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', sealKey(), iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
function unseal(value: string | null): Pending {
  if (!value) return {};
  const data = Buffer.from(value, 'base64url'),
    cipher = createDecipheriv('aes-256-gcm', sealKey(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(data.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}
async function fingerprint(
  client: {
    query: (
      sql: string,
      params: string[],
    ) => Promise<{ rows: Record<string, unknown>[] }>;
  },
  userId: string,
  lock = false,
) {
  const {
    rows: [row],
  } = await client.query(
    `SELECT password_hash,email,username,email_verified,mobile_number,mobile_verified,
    two_factor_enabled,totp_enabled,totp_secret,google_linked,google_sub,status FROM auth_users WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
    [userId],
  );
  if (!row || row.status !== 'active')
    return error('Sign in again to continue.', 401);
  const keys = await client.query(
    'SELECT id,credential_id FROM auth_passkeys WHERE user_id=$1 ORDER BY id',
    [userId],
  );
  return digest(JSON.stringify([row, keys.rows]));
}
const delivery = async () => {
  const settings = await runtimeConfiguration();
  return {
    emailAvailable: settings.PANEL_EMAIL_ENABLED === '1' && Boolean(settings.RESEND_API_KEY?.trim()),
    smsAvailable: settings.PANEL_SMS_ENABLED === '1' && Boolean(settings.TEXTLK_API_TOKEN?.trim()),
  };
};
export async function profileSecurityState(
  user: AppUser,
  rp: RP,
  client?: Pick<PoolClient, 'query'>,
): Promise<ProfileSecurityState> {
  const passkeys = await getUserPasskeys(user.id, client),
    providers = await delivery();
  const methods: SecurityMethod[] = [];
  if (passkeys.some((key) => key.rpId === rp.rpId)) methods.push('passkey');
  if (user.totpEnabled && user.totpSecret) methods.push('authenticator');
  if (user.emailVerified && providers.emailAvailable) methods.push('email');
  if (user.mobileVerified && user.mobileNumber && providers.smsAvailable)
    methods.push('sms');
  return {
    user: publicProfile(user),
    methods,
    passkeys,
    ...providers,
    verificationRequired: user.twoFactorEnabled && methods.length > 0,
  };
}
export async function authorizeProfileChange(
  user: AppUser,
  binding: string,
  rp: RP,
  intent: SecurityIntent,
) {
  await ensureProfileSecurityTables();
  await limitRequests(user.id);
  return withPostgresTransaction(async (client) => {
    const snapshot = await fingerprint(client, user.id, true);
    const current = (await findUserById(user.id, client))!;
    const state = await profileSecurityState(current, rp, client);
    if (state.verificationRequired)
      return { required: true, methods: state.methods };
    const proof = randomBytes(32).toString('base64url');
    await client.query(
      'DELETE FROM auth_profile_grants WHERE expires_at<=now()',
    );
    await client.query(
      `INSERT INTO auth_profile_grants(hash,user_id,binding_hash,intent,snapshot_hash,verified,expires_at)
      VALUES($1,$2,$3,$4,$5,false,now()+interval '5 minutes')`,
      [digest(proof), user.id, profileBinding(binding, rp), intent, snapshot],
    );
    return { proof, verified: false };
  });
}
async function limitRequests(userId: string) {
  const {
    rows: [limit],
  } = await query<{ requests: number }>(
    `INSERT INTO auth_profile_limits(user_id,requests,expires_at)
    VALUES($1,1,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET
    requests=CASE WHEN auth_profile_limits.expires_at<=now() THEN 1 ELSE auth_profile_limits.requests+1 END,
    expires_at=CASE WHEN auth_profile_limits.expires_at<=now() THEN now()+interval '10 minutes' ELSE auth_profile_limits.expires_at END
    RETURNING requests`,
    [userId],
  );
  if (limit.requests > 20)
    error('Too many verification requests. Please try again later.', 429);
}
export async function beginProfileVerification(
  user: AppUser,
  binding: string,
  rp: RP,
  intent: SecurityIntent,
  method: SecurityMethod,
) {
  await ensureProfileSecurityTables();
  await limitRequests(user.id);
  if (!(await profileSecurityState(user, rp)).methods.includes(method))
    error('This verification method is not configured for your account.');
  const id = randomUUID(),
    otp = code(),
    snapshot = await fingerprint({ query }, user.id);
  const passkey =
    method === 'passkey'
      ? await beginPasskeyAuthentication(binding, rp, user.id)
      : undefined;
  await withPostgresTransaction(async (client) => {
    if (method === 'email' || method === 'sms') {
      await client.query('SELECT id FROM auth_users WHERE id=$1 FOR UPDATE', [
        user.id,
      ]);
      const column = method === 'email' ? 'email_sent_at' : 'sms_sent_at';
      const reserved = await client.query(
        `UPDATE auth_profile_limits SET ${column}=now()
        WHERE user_id=$1 AND (${column} IS NULL OR ${column}<=now()-interval '60 seconds') RETURNING user_id`,
        [user.id],
      );
      if (!reserved.rowCount)
        error('Please wait a minute before requesting another code.', 429);
    }
    await client.query(
      'DELETE FROM auth_profile_verifications WHERE expires_at<=now() OR (user_id=$1 AND binding_hash=$2 AND intent=$3)',
      [user.id, profileBinding(binding, rp), intent],
    );
    await client.query(
      'DELETE FROM auth_profile_grants WHERE expires_at<=now()',
    );
    await client.query(
      `INSERT INTO auth_profile_verifications(id,user_id,binding_hash,intent,method,snapshot_hash,code_hash,passkey_challenge,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '5 minutes')`,
      [
        id,
        user.id,
        profileBinding(binding, rp),
        intent,
        method,
        snapshot,
        hashCode(id, otp),
        passkey?.challengeId ?? null,
      ],
    );
  });
  try {
    if (method === 'email')
      await sendAuthEmail({
        to: user.email,
        ...(await buildVerificationEmail({
          purpose: 'profile-security',
          name: user.name,
          code: otp,
        })),
      });
    if (method === 'sms')
      await sendSmsVerificationCode({
        userId: user.id,
        mobileNumber: user.mobileNumber!,
        code: otp,
        purpose: 'profile-security',
      });
    await query(
      'UPDATE auth_profile_verifications SET delivered=true WHERE id=$1',
      [id],
    );
  } catch (cause) {
    await query('DELETE FROM auth_profile_verifications WHERE id=$1', [id]);
    if (method === 'email' || method === 'sms')
      error(
        `Could not send the ${method === 'email' ? 'email' : 'SMS'} verification code. Try again or choose another configured method.`,
        503,
      );
    throw cause;
  }
  return {
    id,
    method,
    ...(passkey && {
      options: passkey.options,
      challengeId: passkey.challengeId,
    }),
  };
}
export async function verifyProfileIdentity(
  user: AppUser,
  binding: string,
  rp: RP,
  input: {
    id: string;
    code?: string;
    response?: AuthenticationResponseJSON;
  },
) {
  await ensureProfileSecurityTables();
  const {
    rows: [challenge],
  } = await query<{
    id: string;
    intent: SecurityIntent;
    method: SecurityMethod;
    snapshot_hash: string;
    code_hash: string;
    passkey_challenge: string;
  }>(
    `
    UPDATE auth_profile_verifications SET attempts=attempts+1
    WHERE id=$1 AND user_id=$2 AND binding_hash=$3 AND delivered AND expires_at>now() AND attempts<5 RETURNING *`,
    [input.id, user.id, profileBinding(binding, rp)],
  );
  if (!challenge)
    error('This verification expired or has too many attempts. Start again.');
  if (challenge.method === 'passkey') {
    if (!input.response) error('Use your passkey to verify.');
    const identity = await finishPasskeyAuthentication(binding, rp, {
      challengeId: challenge.passkey_challenge,
      response: input.response!,
    });
    if (identity.userId !== user.id)
      error('Use a passkey for this account.', 403);
  } else if (challenge.method === 'authenticator') {
    const result = verifyTotpCodeWithCounter(
      user.totpSecret!,
      input.code ?? '',
    );
    if (
      !result.valid ||
      result.counter === null ||
      !(await markTotpCounterUsed(user.id, result.counter))
    )
      error('Authenticator code is invalid or was already used.');
  } else if (
    !/^\d{6}$/.test(input.code ?? '') ||
    !same(hashCode(challenge.id, input.code ?? ''), challenge.code_hash)
  )
    error('Verification code is incorrect.');
  const proof = randomBytes(32).toString('base64url');
  await withPostgresTransaction(async (client) => {
    if ((await fingerprint(client, user.id, true)) !== challenge.snapshot_hash)
      error('Your security settings changed. Verify again.', 409);
    const used = await client.query(
      'DELETE FROM auth_profile_verifications WHERE id=$1 AND expires_at>now() RETURNING id',
      [challenge.id],
    );
    if (!used.rowCount)
      error('This verification was already used. Start again.');
    await client.query(
      `INSERT INTO auth_profile_grants(hash,user_id,binding_hash,intent,snapshot_hash,verified,expires_at)
      VALUES($1,$2,$3,$4,$5,true,now()+interval '5 minutes')`,
      [
        digest(proof),
        user.id,
        profileBinding(binding, rp),
        challenge.intent,
        challenge.snapshot_hash,
      ],
    );
  });
  return { proof };
}
export async function withProfileGrant<T>(
  user: AppUser,
  binding: string,
  rp: RP,
  intent: SecurityIntent,
  proof: string,
  operation: (client: PoolClient, grant: Grant, current: AppUser) => Promise<T>,
  consume = true,
) {
  await ensureProfileSecurityTables();
  if (!/^[A-Za-z0-9_-]{43}$/.test(proof))
    error('Verify your identity before changing this setting.', 403);
  return withPostgresTransaction(async (client) => {
    const snapshot = await fingerprint(client, user.id, true);
    const current = (await findUserById(user.id, client))!;
    const {
      rows: [grant],
    } = await client.query<Grant & { snapshot_hash: string }>(
      `SELECT hash,pending,snapshot_hash,verified FROM auth_profile_grants
      WHERE hash=$1 AND user_id=$2 AND binding_hash=$3 AND intent=$4 AND expires_at>now() FOR UPDATE`,
      [digest(proof), user.id, profileBinding(binding, rp), intent],
    );
    if (!grant || grant.snapshot_hash !== snapshot)
      error(
        'Verification expired or your security settings changed. Verify again.',
        403,
      );
    if (
      !grant.verified &&
      (await profileSecurityState(current, rp, client)).verificationRequired
    )
      error(
        'Your account now requires verification. Verify your identity first.',
        403,
      );
    const result = await operation(client, grant, current);
    if (consume && !(result && typeof result === 'object' && 'error' in result))
      await client.query('DELETE FROM auth_profile_grants WHERE hash=$1', [
        grant.hash,
      ]);
    return result;
  });
}
export async function assertProfileGrant(
  user: AppUser,
  binding: string,
  rp: RP,
  intent: SecurityIntent,
  proof: string,
) {
  return withProfileGrant(
    user,
    binding,
    rp,
    intent,
    proof,
    async () => undefined,
    false,
  );
}
export async function checkRemainingFactors(
  user: AppUser,
  rp: RP,
  remove: 'authenticator' | 'mobile' | 'passkey',
  client: PoolClient,
  keyId?: string,
) {
  const otherKeys =
    remove === 'passkey'
      ? (
          await client.query(
            'SELECT id FROM auth_passkeys WHERE user_id=$1 AND id<>$2 AND rp_id=$3',
            [user.id, keyId, rp.rpId],
          )
        ).rowCount
      : 0;
  if (
    remove === 'passkey' &&
    !user.hasPassword &&
    !(user.googleLinked && await isGoogleAuthConfigured()) &&
    !otherKeys
  )
    error(
      'Add a password or another passkey before removing your last sign-in method.',
    );
  if (!user.twoFactorEnabled) return;
  const configured = (await profileSecurityState(user, rp, client)).methods;
  if (!configured.length) return;
  const remaining = configured.filter(
    (method) => method !== (remove === 'mobile' ? 'sms' : remove),
  );
  if (otherKeys) remaining.push('passkey');
  if (!remaining.length)
    error(
      'Add another verification method or turn off two-factor authentication first.',
    );
}
export async function changeProfileSecurity(
  user: AppUser,
  binding: string,
  rp: RP,
  input: {
    intent: SecurityIntent;
    proof: string;
    stage?: 'prepare' | 'confirm' | 'remove' | 'disconnect';
    values: Record<string, unknown>;
  },
) {
  const { intent, stage, values } = input;
  return withProfileGrant(
    user,
    binding,
    rp,
    intent,
    input.proof,
    async (client, grant, user) => {
      const update = (changes: Parameters<typeof updateUser>[1]) =>
        updateUser(user.id, changes, undefined, client);
      const text = (key: string) =>
        typeof values[key] === 'string' ? (values[key] as string) : '';
      const pending = unseal(grant.pending);
      const savePending = async (value: Pending) =>
        client.query(
          'UPDATE auth_profile_grants SET pending=$2 WHERE hash=$1',
          [grant.hash, seal(value)],
        );
      if (intent === 'password') {
        const password = text('password');
        if (!isStrongPassword(password))
          error(
            'Use 8 or more characters with uppercase, lowercase and a number.',
          );
        if (password !== text('confirmPassword'))
          error('Passwords do not match.');
        await update({ password });
      } else if (intent === 'username') {
        const username = text('username').trim();
        if (username && !isUsername(username)) error('Use a valid username.');
        if (
          username &&
          (
            await client.query(
              'SELECT id FROM auth_users WHERE lower(username)=lower($1) AND id<>$2',
              [username, user.id],
            )
          ).rowCount
        )
          error('This username is already in use.', 409);
        await update({ username });
      } else if (intent === 'two-factor') {
        if (typeof values.enabled !== 'boolean')
          error('Choose whether to enable two-factor authentication.');
        if (
          values.enabled &&
          !(await profileSecurityState(user, rp, client)).methods.length
        )
          error('Set up a verification method first.');
        await update({ twoFactorEnabled: values.enabled as boolean });
      } else if (intent === 'google') {
        if (
          !user.hasPassword &&
          !(await getUserPasskeys(user.id, client)).some(
            (key) => key.rpId === rp.rpId,
          )
        )
          error('Add a password or passkey before disconnecting Google.');
        await update({ googleLinked: false, googleSub: null });
      } else if (
        intent === 'authenticator' ||
        intent === 'mobile' ||
        intent === 'email'
      ) {
        if (stage === 'disconnect') {
          if (
            intent !== 'email' ||
            !user.googleLinked ||
            values.disconnectGoogle !== true
          )
            error('Confirm disconnecting Google before changing your email.');
          const password = text('password');
          if (
            !user.hasPassword &&
            (!isStrongPassword(password) ||
              password !== text('confirmPassword'))
          )
            error(
              'Create and confirm a strong password before disconnecting Google.',
            );
          await update({
            googleLinked: false,
            googleSub: null,
            ...(!user.hasPassword && { password }),
          });
          await client.query(
            'UPDATE auth_profile_grants SET snapshot_hash=$2,pending=NULL WHERE hash=$1',
            [grant.hash, await fingerprint(client, user.id)],
          );
          return { disconnected: true };
        } else if (stage === 'remove') {
          if (intent === 'email') error('Your account needs an email address.');
          await checkRemainingFactors(
            user,
            rp,
            intent as 'mobile' | 'authenticator',
            client,
          );
          await update(
            intent === 'mobile'
              ? { mobileNumber: null, mobileVerified: false }
              : {
                  totpSecret: null,
                  totpEnabled: false,
                  totpLastUsedCounter: null,
                },
          );
        } else if (stage === 'prepare') {
          if (intent === 'authenticator') {
            const secret = generateTotpSecret();
            await savePending({ secret });
            return {
              secret,
              uri: buildTotpUri({
                issuer: META_TITLE,
                account: user.email,
                secret,
              }),
            };
          }
          if (pending.sentAt && Date.now() - pending.sentAt < 60000)
            error('Please wait a minute before requesting another code.', 429);
          const target =
            intent === 'email'
              ? text('email').trim().toLowerCase()
              : (() => {
                  try {
                    return normalizeSriLankaMobile(text('mobileNumber'));
                  } catch {
                    return error('Enter a valid Sri Lankan mobile number.');
                  }
                })();
          if (
            intent === 'email' &&
            (user.googleLinked || !isEmail(target) || target === user.email)
          )
            error(
              user.googleLinked
                ? 'Your email is managed by Google.'
                : 'Enter a new, valid email address.',
            );
          if (intent === 'email' && (await findUserByEmail(target, client)))
            error('This email address is already in use.', 409);
          if (intent === 'email' && !(await delivery()).emailAvailable)
            error('Email verification is not enabled on this panel.');
          if (intent === 'mobile' && !(await delivery()).smsAvailable)
            error('SMS verification is not enabled on this panel.');
          const otp = code();
          try {
            if (intent === 'email')
              await sendAuthEmail({
                to: target,
                ...(await buildVerificationEmail({
                  purpose: 'email-change',
                  name: user.name,
                  code: otp,
                })),
              });
            else
              await sendSmsVerificationCode({
                userId: user.id,
                mobileNumber: target,
                code: otp,
                purpose: 'profile-security',
              });
          } catch {
            error(
              `Unable to send the ${intent === 'email' ? 'email' : 'SMS'} code. Please try again.`,
              503,
            );
          }
          await savePending({
            target,
            codeHash: hashCode(grant.hash + target, otp),
            sentAt: Date.now(),
            attempts: 0,
          });
          return { target, sent: true };
        } else if (stage === 'confirm') {
          if ((pending.attempts ?? 0) >= 5)
            error('Too many attempts. Verify your identity again.', 429);
          let valid = false,
            counter: number | null = null;
          if (intent === 'authenticator' && pending.secret) {
            const result = verifyTotpCodeWithCounter(
              pending.secret,
              text('code'),
            );
            valid = result.valid;
            counter = result.counter;
          } else if (pending.target && pending.codeHash)
            valid =
              /^\d{6}$/.test(text('code')) &&
              same(
                hashCode(grant.hash + pending.target, text('code')),
                pending.codeHash,
              );
          if (!valid) {
            await savePending({
              ...pending,
              attempts: (pending.attempts ?? 0) + 1,
            });
            return { error: 'The verification code is incorrect. Try again.' };
          }
          if (intent === 'authenticator')
            await update({
              totpSecret: pending.secret!,
              totpEnabled: true,
              totpLastUsedCounter: counter,
            });
          else if (intent === 'mobile')
            await update({
              mobileNumber: pending.target!,
              mobileVerified: true,
            });
          else
            await completeProfileEmailChange(
              user.id,
              user.email,
              pending.target!,
              client,
            );
        } else error('Choose a setup action.');
      } else error('This security action is not supported.');
      return { saved: true };
    },
    stage !== 'prepare' && stage !== 'disconnect',
  );
}
