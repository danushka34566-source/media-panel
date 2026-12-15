/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { createHmac, randomUUID } from 'node:crypto';
import {
  ensureAuthTables,
  findUserById,
  upsertGoogleUser,
  completeLoginVerificationChallenge,
  hashPassword,
  passwordMatches,
  sendSmsVerificationCode,
  type AppUser,
} from './users';
import { sendAuthEmail } from './email-delivery';
import { generateTotpSecret } from './totp';
import {
  authorizeProfileChange,
  beginProfileVerification,
  changeProfileSecurity,
  ensureProfileSecurityTables,
  profileSecurityState,
  verifyProfileIdentity,
  withProfileGrant,
} from './profile-security';
import type { SecurityIntent } from './profile-types';

let mockDb: PGlite;
let mockTail: Promise<unknown> = Promise.resolve();
let mockCounter = 0;
let mockInTransaction = false;
const mockQuery = async (text: string, params?: unknown[]) => {
  const result =
    !params && text.includes(';')
      ? (await mockDb.exec(text)).at(-1)!
      : await mockDb.query(text, params);
  return {
    rows: result.rows as Record<string, unknown>[],
    rowCount: result.rows.length || result.affectedRows || 0,
  };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => {
    if (mockInTransaction) {
      throw new Error('Profile transactions must reuse their database client');
    }
    return mockQuery(...args);
  },
  withPostgresTransaction: (
    callback: (client: unknown) => Promise<unknown>,
  ) => {
    const task = mockTail
      .catch(() => undefined)
      .then(async () => {
        await mockDb.exec('BEGIN');
        mockInTransaction = true;
        try {
          const value = await callback({ query: mockQuery });
          await mockDb.exec('COMMIT');
          return value;
        } catch (cause) {
          await mockDb.exec('ROLLBACK');
          throw cause;
        } finally {
          mockInTransaction = false;
        }
      });
    mockTail = task;
    return task;
  },
}));
jest.mock('@/app/config', () => ({
  META_TITLE: 'Test panel',
  BASE_URL: 'https://panel.example',
}));
jest.mock('./email-delivery', () => ({
  sendAuthEmail: jest.fn(async () => undefined),
}));
jest.mock('@react-email/render', () => ({
  render: jest.fn(async () => '<html>Test verification email</html>'),
}));
jest.mock('./users', () => ({
  ...jest.requireActual('./users'),
  sendSmsVerificationCode: jest.fn(async () => undefined),
}));
jest.mock('simplewebauthn-server', () => ({
  generateAuthenticationOptions: jest.fn(async () => ({
    challenge: randomUUID(),
  })),
  verifyAuthenticationResponse: jest.fn(async () => ({
    verified: true,
    authenticationInfo: {
      userVerified: true,
      newCounter: ++mockCounter,
      credentialBackedUp: true,
    },
  })),
}));
const owner = randomUUID(),
  other = randomUUID(),
  binding = 'test-browser-binding';
const rp = {
  origin: 'https://panel.example',
  rpId: 'panel.example',
  name: 'Test panel',
};
const actor = async () => (await findUserById(owner))!;
const lastEmailCode = () =>
  jest
    .mocked(sendAuthEmail)
    .mock.calls.at(-1)![0]
    .text.match(/\b\d{6}\b/)![0];
async function proof(intent: SecurityIntent) {
  await mockQuery(
    "UPDATE auth_profile_limits SET email_sent_at=now()-interval '61 seconds'",
  );
  const start = await beginProfileVerification(
    await actor(),
    binding,
    rp,
    intent,
    'email',
  );
  return (
    await verifyProfileIdentity(await actor(), binding, rp, {
      id: start.id,
      code: lastEmailCode(),
    })
  ).proof;
}
async function direct(intent: SecurityIntent) {
  const grant = await authorizeProfileChange(
    await actor(),
    binding,
    rp,
    intent,
  );
  if (!('proof' in grant) || !grant.proof)
    throw new Error('Expected a session-authorized change');
  return grant.proof;
}
function totp(secret: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret)
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((part) => parseInt(part, 2)),
  );
  const moving = Buffer.alloc(8);
  moving.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', bytes).update(moving).digest(),
    offset = hash.at(-1)! & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    '0',
  );
}
beforeAll(async () => {
  mockDb = new (
    globalThis as unknown as { PGliteTest: typeof PGlite }
  ).PGliteTest();
  await mockDb.exec(
    'CREATE ROLE anon;CREATE ROLE authenticated;ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon,authenticated;',
  );
  await ensureAuthTables();
  await ensureProfileSecurityTables();
}, 30000);
beforeEach(async () => {
  jest.clearAllMocks();
  mockCounter = 0;
  process.env.AUTH_SECRET = 'test-profile-encryption-secret';
  process.env.RESEND_API_KEY = 'test-delivery-key';
  process.env.TEXTLK_API_TOKEN = 'test-sms-key';
  await mockDb.exec('TRUNCATE auth_users CASCADE');
  for (const [id, email] of [
    [owner, 'owner@example.test'],
    [other, 'other@example.test'],
  ])
    await mockQuery(
      `INSERT INTO auth_users(id,name,first_name,last_name,email,username,password_hash,role,status,email_verified,two_factor_enabled)
    VALUES($1,'Test Owner','Test','Owner',$2,$4,$3,'superadmin','active',true,true)`,
      [id, email, hashPassword('Original password 123'), id],
    );
});
afterAll(async () => {
  await mockTail.catch(() => undefined);
  await mockDb.close();
});

it('requires configured verification with 2FA on and does not expose account secrets', async () => {
  const secret = generateTotpSecret();
  await mockQuery(
    'UPDATE auth_users SET totp_secret=$2,totp_enabled=true WHERE id=$1',
    [owner, secret],
  );
  const state = await profileSecurityState(await actor(), rp);
  expect(state.verificationRequired).toBe(true);
  expect(state.methods).toEqual(['authenticator', 'email']);
  expect(state.user).not.toHaveProperty('totpSecret');
  expect(JSON.stringify(state)).not.toContain(secret);
  expect(
    await authorizeProfileChange(await actor(), binding, rp, 'password'),
  ).toMatchObject({ required: true });
});
it('goes directly to changes with 2FA off, even when verification providers are configured', async () => {
  await mockQuery(
    'UPDATE auth_users SET two_factor_enabled=false WHERE id=$1',
    [owner],
  );
  const token = await direct('password');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'password',
    proof: token,
    values: {
      password: 'New password 456',
      confirmPassword: 'New password 456',
    },
  });
  const {
    rows: [stored],
  } = await mockQuery('SELECT password_hash FROM auth_users WHERE id=$1', [
    owner,
  ]);
  expect(
    passwordMatches('New password 456', stored.password_hash as string),
  ).toBe(true);
  expect(sendAuthEmail).not.toHaveBeenCalled();
});
it('does not dead-end Google-only accounts without usable verification methods', async () => {
  process.env.RESEND_API_KEY = '';
  process.env.TEXTLK_API_TOKEN = '';
  process.env.TEXT_LK_API_TOKEN = '';
  await mockQuery(
    "UPDATE auth_users SET google_linked=true,google_sub='test-google',password_hash=null WHERE id=$1",
    [owner],
  );
  expect((await profileSecurityState(await actor(), rp)).methods).toEqual([]);
  const token = await direct('password');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'password',
    proof: token,
    values: {
      password: 'Added password 456',
      confirmPassword: 'Added password 456',
    },
  });
  expect((await actor()).hasPassword).toBe(true);
  expect(sendAuthEmail).not.toHaveBeenCalled();
});
it('does not accept a client claim that verification is unnecessary', async () => {
  await expect(
    changeProfileSecurity(await actor(), binding, rp, {
      intent: 'password',
      proof: 'x'.repeat(43),
      values: {
        password: 'New password 456',
        confirmPassword: 'New password 456',
        verified: true,
      },
    }),
  ).rejects.toMatchObject({ status: 403 });
});
it('checks the locked account instead of trusting an outdated 2FA flag', async () => {
  await mockQuery(
    'UPDATE auth_users SET two_factor_enabled=false WHERE id=$1',
    [owner],
  );
  const outdated = await actor();
  await mockQuery('UPDATE auth_users SET two_factor_enabled=true WHERE id=$1', [
    owner,
  ]);
  expect(
    await authorizeProfileChange(outdated, binding, rp, 'password'),
  ).toMatchObject({ required: true });
});
it('binds grants to their owner, browser, origin and exact security intent', async () => {
  const token = await proof('password');
  for (const [user, browser, origin, intent] of [
    [(await findUserById(other))!, binding, rp, 'password'],
    [await actor(), 'different-browser', rp, 'password'],
    [
      await actor(),
      binding,
      { ...rp, origin: 'https://different.example' },
      'password',
    ],
    [await actor(), binding, rp, 'two-factor'],
  ] as const)
    await expect(
      withProfileGrant(
        user,
        browser,
        origin,
        intent,
        token,
        async () => undefined,
      ),
    ).rejects.toMatchObject({ status: 403 });
  await withProfileGrant(
    await actor(),
    binding,
    rp,
    'password',
    token,
    async () => undefined,
  );
  await expect(
    withProfileGrant(
      await actor(),
      binding,
      rp,
      'password',
      token,
      async () => undefined,
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it('consumes a grant once under competing changes', async () => {
  const token = await proof('password');
  let changes = 0;
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      withProfileGrant(
        { id: owner } as AppUser,
        binding,
        rp,
        'password',
        token,
        async () => {
          changes++;
        },
      ),
    ),
  );
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  expect(changes).toBe(1);
});
it('limits code attempts and prevents old verification after an account change', async () => {
  const start = await beginProfileVerification(
      await actor(),
      binding,
      rp,
      'password',
      'email',
    ),
    otp = lastEmailCode();
  for (let i = 0; i < 5; i++)
    await expect(
      verifyProfileIdentity(await actor(), binding, rp, {
        id: start.id,
        code: 'invalid',
      }),
    ).rejects.toMatchObject({ status: 400 });
  await expect(
    verifyProfileIdentity(await actor(), binding, rp, {
      id: start.id,
      code: otp,
    }),
  ).rejects.toThrow(/too many attempts/);
  await mockQuery(
    "UPDATE auth_profile_limits SET email_sent_at=now()-interval '61 seconds'",
  );
  const changed = await beginProfileVerification(
    await actor(),
    binding,
    rp,
    'password',
    'email',
  );
  await mockQuery('UPDATE auth_users SET password_hash=$2 WHERE id=$1', [
    owner,
    hashPassword('Changed elsewhere 123'),
  ]);
  await expect(
    verifyProfileIdentity(await actor(), binding, rp, {
      id: changed.id,
      code: lastEmailCode(),
    }),
  ).rejects.toMatchObject({ status: 409 });
});
it('enforces expiry, account suspension, and new verification policy after authorization', async () => {
  await mockQuery(
    'UPDATE auth_users SET two_factor_enabled=false WHERE id=$1',
    [owner],
  );
  let token = await direct('password');
  await mockQuery(
    "UPDATE auth_profile_grants SET expires_at=now()-interval '1 second'",
  );
  await expect(
    withProfileGrant(
      await actor(),
      binding,
      rp,
      'password',
      token,
      async () => undefined,
    ),
  ).rejects.toMatchObject({ status: 403 });
  token = await direct('password');
  await mockQuery('UPDATE auth_users SET two_factor_enabled=true WHERE id=$1', [
    owner,
  ]);
  await expect(
    withProfileGrant(
      await actor(),
      binding,
      rp,
      'password',
      token,
      async () => undefined,
    ),
  ).rejects.toMatchObject({ status: 403 });
  const verified = await proof('password');
  await mockQuery("UPDATE auth_users SET status='disabled' WHERE id=$1", [
    owner,
  ]);
  await expect(
    withProfileGrant(
      await actor(),
      binding,
      rp,
      'password',
      verified,
      async () => undefined,
    ),
  ).rejects.toMatchObject({ status: 401 });
});
it('requires verification if a provider becomes available after a methodless authorization', async () => {
  process.env.RESEND_API_KEY = '';
  process.env.TEXTLK_API_TOKEN = '';
  const token = await direct('password');
  process.env.RESEND_API_KEY = 'test-provider-now-available';
  await expect(
    withProfileGrant(
      await actor(),
      binding,
      rp,
      'password',
      token,
      async () => undefined,
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it('keeps a configured authenticator intact until the replacement code is confirmed', async () => {
  const original = generateTotpSecret();
  await mockQuery(
    'UPDATE auth_users SET totp_secret=$2,totp_enabled=true WHERE id=$1',
    [owner, original],
  );
  const token = await proof('authenticator');
  const setup = await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'authenticator',
    proof: token,
    stage: 'prepare',
    values: {},
  });
  expect((await actor()).totpSecret).toBe(original);
  expect('secret' in setup).toBe(true);
  const secret = (setup as { secret: string }).secret;
  const pending = (await mockQuery('SELECT pending FROM auth_profile_grants'))
    .rows[0].pending as string;
  expect(pending).not.toContain(secret);
  expect(
    await changeProfileSecurity(await actor(), binding, rp, {
      intent: 'authenticator',
      proof: token,
      stage: 'confirm',
      values: { code: 'invalid' },
    }),
  ).toHaveProperty('error');
  expect((await actor()).totpSecret).toBe(original);
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'authenticator',
    proof: token,
    stage: 'confirm',
    values: { code: totp(secret) },
  });
  expect((await actor()).totpSecret).toBe(secret);
  expect((await actor()).totpEnabled).toBe(true);
});
it('stages phone changes and binds the code to the original destination', async () => {
  await mockQuery(
    "UPDATE auth_users SET mobile_number='+94771234567',mobile_verified=true WHERE id=$1",
    [owner],
  );
  const token = await proof('mobile');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'mobile',
    proof: token,
    stage: 'prepare',
    values: { mobileNumber: '0772345678' },
  });
  expect((await actor()).mobileNumber).toBe('+94771234567');
  const otp = jest.mocked(sendSmsVerificationCode).mock.calls.at(-1)![0].code;
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'mobile',
    proof: token,
    stage: 'confirm',
    values: { code: otp, mobileNumber: '+94779999999' },
  });
  expect((await actor()).mobileNumber).toBe('+94772345678');
});
it('keeps the current email until both identity and the new address are verified', async () => {
  const token = await proof('email');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'prepare',
    values: { email: 'new@example.test' },
  });
  expect((await actor()).email).toBe('owner@example.test');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'confirm',
    values: { code: lastEmailCode(), email: 'injected@example.test' },
  });
  expect((await actor()).email).toBe('new@example.test');
  expect((await actor()).emailVerified).toBe(true);
});
it('toggles 2FA without removing configured methods and cannot enable it without one', async () => {
  const secret = generateTotpSecret();
  await mockQuery(
    'UPDATE auth_users SET totp_secret=$2,totp_enabled=true WHERE id=$1',
    [owner, secret],
  );
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'two-factor',
    proof: await proof('two-factor'),
    values: { enabled: false },
  });
  expect((await actor()).totpSecret).toBe(secret);
  expect((await actor()).totpEnabled).toBe(true);
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'two-factor',
    proof: await direct('two-factor'),
    values: { enabled: true },
  });
  expect((await actor()).twoFactorEnabled).toBe(true);
});
it('prevents removing the last usable 2FA method or disconnecting the last sign-in provider', async () => {
  const secret = generateTotpSecret();
  process.env.RESEND_API_KEY = '';
  await mockQuery(
    'UPDATE auth_users SET totp_secret=$2,totp_enabled=true WHERE id=$1',
    [owner, secret],
  );
  const start = await beginProfileVerification(
    await actor(),
    binding,
    rp,
    'authenticator',
    'authenticator',
  );
  const token = (
    await verifyProfileIdentity(await actor(), binding, rp, {
      id: start.id,
      code: totp(secret),
    })
  ).proof;
  await expect(
    changeProfileSecurity(await actor(), binding, rp, {
      intent: 'authenticator',
      proof: token,
      stage: 'remove',
      values: {},
    }),
  ).rejects.toThrow(/another verification method/);
  await mockQuery(
    'UPDATE auth_users SET two_factor_enabled=false,password_hash=null,totp_enabled=false,totp_secret=null,google_linked=true WHERE id=$1',
    [owner],
  );
  await expect(
    changeProfileSecurity(await actor(), binding, rp, {
      intent: 'google',
      proof: await direct('google'),
      values: {},
    }),
  ).rejects.toThrow(/password or passkey/);
});
it('does not bypass verification after a configured delivery provider fails', async () => {
  jest
    .mocked(sendAuthEmail)
    .mockRejectedValueOnce(new Error('Fixture provider failure'));
  await expect(
    beginProfileVerification(await actor(), binding, rp, 'password', 'email'),
  ).rejects.toMatchObject({ status: 503 });
  expect(
    await authorizeProfileChange(await actor(), binding, rp, 'password'),
  ).toMatchObject({ required: true });
  expect(
    (await mockQuery('SELECT id FROM auth_profile_verifications')).rowCount,
  ).toBe(0);
});
it('keeps delivery cooldowns when switching verification methods', async () => {
  await mockQuery(
    'UPDATE auth_users SET totp_enabled=true,totp_secret=$2 WHERE id=$1',
    [owner, generateTotpSecret()],
  );
  await beginProfileVerification(
    await actor(),
    binding,
    rp,
    'password',
    'email',
  );
  await beginProfileVerification(
    await actor(),
    binding,
    rp,
    'password',
    'authenticator',
  );
  await expect(
    beginProfileVerification(await actor(), binding, rp, 'password', 'email'),
  ).rejects.toMatchObject({ status: 429 });
  expect(sendAuthEmail).toHaveBeenCalledTimes(1);
});
it('requires consent and a password before disconnecting Google to change email', async () => {
  await mockQuery(
    "UPDATE auth_users SET google_linked=true,google_sub='original-google',password_hash=NULL,two_factor_enabled=false WHERE id=$1",
    [owner],
  );
  const token = await direct('email');
  await expect(
    changeProfileSecurity(await actor(), binding, rp, {
      intent: 'email',
      proof: token,
      stage: 'disconnect',
      values: { disconnectGoogle: false },
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    changeProfileSecurity(await actor(), binding, rp, {
      intent: 'email',
      proof: token,
      stage: 'disconnect',
      values: { disconnectGoogle: true },
    }),
  ).rejects.toThrow(/password/);
  expect((await actor()).googleLinked).toBe(true);
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'disconnect',
    values: {
      disconnectGoogle: true,
      password: 'New password 456',
      confirmPassword: 'New password 456',
    },
  });
  expect(await actor()).toMatchObject({
    googleLinked: false,
    hasPassword: true,
    email: 'owner@example.test',
  });
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'prepare',
    values: { email: 'changed@example.test' },
  });
  expect((await actor()).email).toBe('owner@example.test');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'confirm',
    values: { code: lastEmailCode() },
  });
  expect(await actor()).toMatchObject({
    email: 'changed@example.test',
    emailVerified: true,
    googleLinked: false,
  });
  await upsertGoogleUser({
    googleSub: 'new-google',
    email: 'changed@example.test',
    name: 'Google Name',
    expectedLinkUserId: owner,
  });
  expect((await actor()).googleLinked).toBe(true);
});
it('keeps an existing password when disconnecting Google for an email change', async () => {
  await mockQuery(
    "UPDATE auth_users SET google_linked=true,google_sub='original-google',two_factor_enabled=false WHERE id=$1",
    [owner],
  );
  const token = await direct('email');
  await changeProfileSecurity(await actor(), binding, rp, {
    intent: 'email',
    proof: token,
    stage: 'disconnect',
    values: { disconnectGoogle: true, password: 'should-not-replace' },
  });
  const {
    rows: [stored],
  } = await mockQuery('SELECT password_hash FROM auth_users WHERE id=$1', [
    owner,
  ]);
  expect(
    passwordMatches('Original password 123', stored.password_hash as string),
  ).toBe(true);
});
it('defers matching-email Google sign-in linking until verification, even with 2FA off', async () => {
  await mockQuery(
    'UPDATE auth_users SET two_factor_enabled=false WHERE id=$1',
    [owner],
  );
  const input = {
    googleSub: 'new-google',
    email: 'owner@example.test',
    name: 'Google Name',
    startLoginVerification: true,
  };
  const pending = await upsertGoogleUser(input);
  expect(pending.googleLinked).toBe(false);
  expect(pending.loginVerificationNonce).toBeTruthy();
  expect(
    await completeLoginVerificationChallenge(owner, 'incorrect-nonce'),
  ).toBe(false);
  const retry = await upsertGoogleUser(input);
  expect(retry.googleLinked).toBe(false);
  expect(retry.loginVerificationNonce).not.toBe(pending.loginVerificationNonce);
  expect(
    await completeLoginVerificationChallenge(
      owner,
      pending.loginVerificationNonce!,
    ),
  ).toBe(false);
  expect(
    await completeLoginVerificationChallenge(
      owner,
      retry.loginVerificationNonce!,
    ),
  ).toBe(true);
  expect(await actor()).toMatchObject({
    googleLinked: true,
    googleSub: 'new-google',
    twoFactorEnabled: false,
  });
  expect(
    (await upsertGoogleUser(input)).loginVerificationNonce,
  ).toBeUndefined();
});
it('does not link a pending Google identity through another login challenge', async () => {
  const pending = await upsertGoogleUser({
    googleSub: 'new-google',
    email: 'owner@example.test',
    name: 'Google Name',
  });
  await mockQuery(
    "UPDATE auth_users SET login_verification_nonce='different-login' WHERE id=$1",
    [owner],
  );
  expect(
    await completeLoginVerificationChallenge(owner, 'different-login'),
  ).toBe(true);
  expect((await actor()).googleLinked).toBe(false);
  expect(
    await completeLoginVerificationChallenge(
      owner,
      pending.loginVerificationNonce!,
    ),
  ).toBe(false);
});
it('requires new verification for a disconnected Google identity even if an old subject remains', async () => {
  await mockQuery(
    "UPDATE auth_users SET google_linked=false,google_sub='old-google',two_factor_enabled=false WHERE id=$1",
    [owner],
  );
  const pending = await upsertGoogleUser({
    googleSub: 'old-google',
    email: 'owner@example.test',
    name: 'Google Name',
    startLoginVerification: true,
  });
  expect(pending.googleLinked).toBe(false);
  expect(pending.loginVerificationNonce).toBeTruthy();
});
it('removes unverified signup passwords only after the Google identity is verified', async () => {
  await mockQuery('UPDATE auth_users SET email_verified=false WHERE id=$1', [
    owner,
  ]);
  const pending = await upsertGoogleUser({
    googleSub: 'new-google',
    email: 'owner@example.test',
    name: 'Google Name',
    startLoginVerification: true,
  });
  expect(pending.hasPassword).toBe(true);
  expect(pending.googleLinked).toBe(false);
  expect(
    await completeLoginVerificationChallenge(
      owner,
      pending.loginVerificationNonce!,
    ),
  ).toBe(true);
  expect(await actor()).toMatchObject({
    hasPassword: false,
    emailVerified: true,
    googleLinked: true,
  });
});
it('protects new verification tables from browser roles', async () => {
  for (const table of [
    'auth_profile_verifications',
    'auth_profile_grants',
    'auth_profile_limits',
  ]) {
    const {
      rows: [row],
    } = await mockQuery(
      `SELECT relrowsecurity,has_table_privilege('authenticated',$1,'SELECT') AS readable FROM pg_class WHERE oid=$1::regclass`,
      [table],
    );
    expect(row).toEqual({ relrowsecurity: true, readable: false });
  }
});
