import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NextAuth, { type NextAuthConfig, type Session } from 'next-auth';
import { NextRequest } from 'next/server';
import SignInPage from '../app/sign-in/page';
import SignUpPage from '../app/sign-up/page';
import VerifyLoginPage from '../app/verify-login/page';
import { VerifyEmailForm, PasswordResetForm } from '@/auth/AuthFlowForms';
import {
  completePendingSignInVerificationAction,
  confirmProfileEmailChangeAction,
  getMediaSortPreferenceAction,
  getUsersAction,
  resendSignUpVerificationAction,
  saveProfileAction,
  signInAction,
  signInWithGoogleAction,
  signOutAction,
} from '@/auth/actions';
import { isSessionAuthorized } from '@/auth/api';
import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { getPageAccessForAuthorization, getSiteAccessSettingsForAuthorization } from '@/auth/site-access';
import { VerificationCodeCooldownError } from '@/auth/login-verification';
import AuthHomeLink from '@/auth/AuthHomeLink';
import { Children, isValidElement } from 'react';
import { clearGoogleAccountLink, getGoogleAccountLink } from '@/auth/google-link';
import { getUserPasskeys } from '@/auth/passkeys';
import { createWebSession, readWebSession, revokeWebSession } from '@/auth/web-sessions';
import {
  createSmsVerificationCode,
  createVerificationCode,
  completeProfileEmailChange,
  findUserByEmail,
  findUserById,
  findUserSessionStateById,
  getGoogleSignInState,
  getUserLoginVerificationOptions,
  getUserMediaSortBy,
  sendSmsVerificationCode,
  sendVerificationEmail,
  updateUser,
  upsertGoogleUser,
  verifyCode,
  verifyPassword,
  type AppUser,
} from '@/auth/users';
import {
  KEY_2FA_REQUIRED,
  KEY_2FA_CODE_SENT,
  KEY_2FA_CODE_AVAILABLE,
  KEY_CREDENTIALS_SUCCESS,
  KEY_CREDENTIALS_SIGN_IN_ERROR,
  SIGNUP_VERIFICATION_REQUESTED,
  parseTwoFactorResponse,
} from '@/auth';

const mockAuth = jest.fn();
const mockAfter = jest.fn();
const mockSignIn = jest.fn();
const mockSignOut = jest.fn();
const mockCookieJar = { getAll: jest.fn(() => [] as { name: string }[]), set: jest.fn(), delete: jest.fn() };
jest.mock('../src/auth/web-sessions', () => ({
  createWebSession: jest.fn(async () => '00000000-0000-4000-8000-000000000001'),
  readWebSession: jest.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001',
    createdAt: Date.now(), lastActivityAt: Date.now(), expiresAt: Date.now()+3*86400_000,
    idleTimeoutMinutes: 20, serverNow: Date.now() })),
  revokeWebSession: jest.fn(async () => undefined),
}));

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    auth: (...args: unknown[]) => mockAuth(...args),
    handlers: {},
    signIn: (...args: unknown[]) => mockSignIn(...args),
    signOut: (...args: unknown[]) => mockSignOut(...args),
  })),
}));
jest.mock('next-auth/providers/credentials', () => (options: unknown) => options);
jest.mock('next-auth/providers/google', () => ({}));
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => Promise<void>) => mockAfter(task),
}));
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useRouter: () => ({}),
}));
jest.mock('next/cache', () => ({
  revalidatePath: jest.fn(),
  revalidateTag: jest.fn(),
}));
jest.mock('next/headers', () => ({
  ...jest.requireActual('next/headers'),
  headers: async () => new Headers(),
  cookies: async () => mockCookieJar,
}));
jest.mock('../src/app/path', () => ({
  PATH_ADMIN: '/admin',
  PATH_ADMIN_PHOTOS: '/admin/media',
  PATH_ROOT: '/',
  PATH_SETUP: '/setup',
  PATH_SIGN_IN: '/sign-in',
  PATH_SIGN_IN_ERROR: '/sign-in/error',
  PATH_PROFILE: '/profile',
  PATH_VERIFY_LOGIN: '/verify-login',
  isPathProtected: (pathname: string) => pathname.startsWith('/admin') ||
    pathname === '/verify-login',
}));
jest.mock('../src/app/config', () => ({}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('../src/auth/SignInForm', () => () => null);
jest.mock('../src/auth/google-link', () => ({
  beginGoogleAccountLink: jest.fn(),
  clearGoogleAccountLink: jest.fn(),
  getGoogleAccountLink: jest.fn(),
}));
jest.mock('../src/auth/google-setup', () => ({
  isGoogleSuperAdminSetup: async () => false,
}));
jest.mock('../src/auth/passkeys', () => ({ getUserPasskeys: jest.fn(async () => []) }));
jest.mock('../src/auth/passkey-http', () => ({ passkeyConfiguration: () => ({ rpId: 'panel.example' }) }));
jest.mock('../src/auth/panel-setup-code', () => ({
  announcePanelSetupCode: jest.fn(),
  verifyPanelSetupCode: jest.fn(),
}));
jest.mock('../src/auth/CompleteSignInVerificationForm', () => () => null);
jest.mock('../src/auth/AuthPageShell', () => () => null);
jest.mock('../src/i18n/state/server', () => ({
  getAppText: async () => ({ nav: { home: 'Home' } }),
}));
jest.mock('../src/utility/usePrefersReducedMotion', () => () => true);
jest.mock('../src/auth/site-access', () => ({
  getPageAccessForAuthorization: jest.fn(),
  getSiteAccessSettingsForAuthorization: jest.fn(async () => ({
    siteVisibility: 'public',
    newRegistrationsEnabled: true,
    registrationApprovalRequired: false,
    loginVerificationRequired: false,
  })),
}));
jest.mock('../src/auth/users', () => ({
  createSmsVerificationCode: jest.fn(),
  createVerificationCode: jest.fn(),
  completeProfileEmailChange: jest.fn(),
  findUserByEmail: jest.fn(),
  findUserById: jest.fn(),
  findUserSessionStateById: jest.fn(),
  getGoogleSignInState: jest.fn(),
  getUserLoginVerificationOptions: jest.fn(async () => ({ authenticator: false, sms: false })),
  getUserMediaSortBy: jest.fn(),
  hasSuperAdmin: async () => true,
  isEmail: (value: string) => value.includes('@'),
  sendVerificationEmail: jest.fn(),
  sendSmsVerificationCode: jest.fn(),
  updateUser: jest.fn(),
  upsertGoogleUser: jest.fn(),
  verifyCode: jest.fn(),
  verifyPassword: jest.fn(),
}));

const pendingSession: Session = {
  expires: '',
  user: {
    id: 'account',
    status: 'active',
    role: 'superadmin',
    twoFactorPending: true,
  },
};
const verifiedSession: Session = {
  ...pendingSession,
  user: { ...pendingSession.user, twoFactorPending: false },
};
const openPageAccess = {
  hasSuperAdmin: true,
  siteAccess: {
    siteVisibility: 'public', newRegistrationsEnabled: true,
    registrationApprovalRequired: false,
    loginVerificationRequired: false,
  },
} as const;
const destination = '/admin/media?page=2';
const getAuthConfiguration = async () => {
  const factory = jest.mocked(NextAuth).mock.calls[0][0];
  return typeof factory === 'function' ? await factory(undefined) : factory;
};
const routeAuthorization: NonNullable<NonNullable<NextAuthConfig['callbacks']>['authorized']> =
  async args => (await getAuthConfiguration()).callbacks!.authorized!(args);
const googleCallback: NonNullable<NonNullable<NextAuthConfig['callbacks']>['signIn']> =
  async args => (await getAuthConfiguration()).callbacks!.signIn!(args);

it('does not let a direct credentials callback impersonate a verified passkey sign-in', async () => {
  const providers = (await getAuthConfiguration()).providers;
  const passkey = providers.find(provider => typeof provider === 'object' && provider.id === 'passkey') as unknown as {
    authorize: (credentials: {proof:string},request:Request) => Promise<unknown>
  };
  expect(passkey).toBeDefined();
  await expect(passkey.authorize({proof:'made-up-public-proof'},new Request('https://panel.example/api/auth/callback/passkey'))).resolves.toBeNull();
});
const originalResponseRedirect = Object.getOwnPropertyDescriptor(
  Response, 'redirect',
);

it.each(['/','/grid/shuffle','https://untrusted.example/'])('requests Google account selection and preserves a safe callback %s', async callback => {
  const environment = jest.replaceProperty(process, 'env', { ...process.env, AUTH_GOOGLE_ID: 'fixture-client', AUTH_GOOGLE_SECRET: 'fixture-secret' });
  try {
    const form = new FormData();form.set('callbackUrl',callback);
    await signInWithGoogleAction(form);
    expect(mockSignIn).toHaveBeenCalledWith('google', { redirectTo: callback.startsWith('/') ? callback : '/' }, { prompt: 'select_account' });
    expect(clearGoogleAccountLink).toHaveBeenCalledTimes(1);
  } finally { environment.restore(); }
});

beforeAll(() => {
  Object.defineProperty(Response, 'redirect', {
    configurable: true,
    value: (url: string | URL) => new Response(null, {
      status: 302,
      headers: { Location: String(url) },
    }),
  });
});

afterAll(() => {
  if (originalResponseRedirect) {
    Object.defineProperty(Response, 'redirect', originalResponseRedirect);
  } else {
    Reflect.deleteProperty(Response, 'redirect');
  }
});

beforeEach(() => {
  mockAuth.mockReset();
  mockSignIn.mockReset();
  jest.mocked(getUserPasskeys).mockReset().mockResolvedValue([]);
  mockSignOut.mockReset().mockResolvedValue(undefined);
  mockCookieJar.getAll.mockReset().mockReturnValue([]);
  mockCookieJar.set.mockClear();
  mockCookieJar.delete.mockClear();
  jest.mocked(verifyPassword).mockReset();
  mockAfter.mockClear();
  jest.mocked(findUserByEmail).mockReset();
  jest.mocked(createVerificationCode).mockReset().mockResolvedValue('123456');
  jest.mocked(sendVerificationEmail).mockReset().mockResolvedValue(undefined);
  jest.mocked(updateUser).mockReset();
  jest.mocked(verifyCode).mockReset();
  jest.mocked(completeProfileEmailChange).mockReset();
  jest.mocked(getGoogleAccountLink).mockReset();
  jest.mocked(getGoogleSignInState).mockReset();
  jest.mocked(upsertGoogleUser).mockReset();
  jest.mocked(getPageAccessForAuthorization).mockReset().mockResolvedValue(openPageAccess);
  jest.mocked(getSiteAccessSettingsForAuthorization).mockReset().mockResolvedValue(openPageAccess.siteAccess);
  jest.mocked(getUserLoginVerificationOptions).mockReset()
    .mockResolvedValue({ authenticator: false, sms: false });
  jest.mocked(getUserMediaSortBy).mockReset();
  jest.mocked(clearGoogleAccountLink).mockClear();
});

it('expires both session cookie variants and the account hint when signing out', async () => {
  mockCookieJar.getAll.mockReturnValue([
    { name: 'authjs.session-token' },
    { name: '__Secure-authjs.session-token.0' },
    { name: 'media-sort' },
  ]);

  await signOutAction();

  expect(mockSignOut).toHaveBeenCalledWith({ redirect: false, redirectTo: '/' });
  expect(mockCookieJar.set).toHaveBeenCalledWith('authjs.session-token', '',
    expect.objectContaining({ path: '/', maxAge: 0, httpOnly: true, secure: false }));
  expect(mockCookieJar.set).toHaveBeenCalledWith('__Secure-authjs.session-token.0', '',
    expect.objectContaining({ path: '/', maxAge: 0, httpOnly: true, secure: true }));
  expect(mockCookieJar.set).toHaveBeenCalledTimes(2);
  expect(mockCookieJar.delete).toHaveBeenCalledWith('authjs.email');
});

it.each(['createdAtAsc', null])('uses session sort %s without a preference query', async mediaSortBy => {
  mockAuth.mockResolvedValue({
    ...verifiedSession, user: { ...verifiedSession.user, mediaSortBy },
  });

  await expect(getMediaSortPreferenceAction()).resolves.toBe(mediaSortBy);
  expect(getUserMediaSortBy).not.toHaveBeenCalled();
});

it('loads a sort separately when the older session row lacks its preference field', async () => {
  mockAuth.mockResolvedValue(verifiedSession);
  jest.mocked(getUserMediaSortBy).mockResolvedValue('createdAtAsc');

  await expect(getMediaSortPreferenceAction()).resolves.toBe('createdAtAsc');
  expect(getUserMediaSortBy).toHaveBeenCalledWith('account');
});

it.each([false, true])('refreshes session preferences with verification pending: %s', async pending => {
  const { jwt, session } = (await getAuthConfiguration())
    .callbacks!;
  const loginVerificationNonce = pending ? 'test-nonce' : undefined;
  const mediaDisplayPreferences = { wideGridEnabled: true, videoPreviewMode: 'all' as const };
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({
    id: 'account', name: 'Account', email: 'account@example.test',
    role: 'superadmin', status: 'active', hasSuperAdmin: true,
    mediaSortBy: 'createdAtAsc', mediaDisplayPreferences, loginVerificationNonce,
  });

  const token = await jwt!({
    token: {
      id: 'account', loginVerificationNonce, mediaSortBy: 'takenAt',
      sessionKind: 'web', webSessionId: '00000000-0000-4000-8000-000000000001',
      mediaDisplayPreferences: { wideGridEnabled: false, videoPreviewMode: 'off' },
    },
    // Auth.js omits the user on session refresh despite the callback type.
    user: undefined!,
  });
  const sessionData = await session!({
    session: { ...verifiedSession, user: { ...verifiedSession.user } },
    token: token!,
  } as Parameters<NonNullable<typeof session>>[0]);

  expect(sessionData.user).toMatchObject({
    mediaSortBy: 'createdAtAsc',
    twoFactorPending: pending,
    mediaDisplayPreferences: pending ? undefined : mediaDisplayPreferences,
  });
});

it('requires one new sign-in for legacy browser cookies with no trustworthy activity history', async () => {
  const jwt=(await getAuthConfiguration()).callbacks!.jwt!;
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({ id:'account',name:'Account',email:profileEmail,
    role:'user',status:'active',hasSuperAdmin:true });
  expect(await jwt({ token:{id:'account'},user:undefined! })).toBeNull();
});

it('permanently revokes a browser record when account validation rejects its identity',async()=>{
  const jwt=(await getAuthConfiguration()).callbacks!.jwt!;
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({id:'account',name:'Account',email:profileEmail,
    role:'user',status:'disabled',hasSuperAdmin:true});
  const token=await jwt({token:{id:'account',sessionKind:'web',webSessionId:'00000000-0000-4000-8000-000000000001'},user:undefined!});
  expect(token?.id).toBeUndefined();
  expect(revokeWebSession).toHaveBeenLastCalledWith('00000000-0000-4000-8000-000000000001','account');
});

it('checks the stored web session on every refresh and ignores client attempts to change its kind', async () => {
  const jwt=(await getAuthConfiguration()).callbacks!.jwt!;
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({ id:'account',name:'Account',email:profileEmail,
    role:'user',status:'active',hasSuperAdmin:true });
  jest.mocked(readWebSession).mockResolvedValueOnce(undefined);
  const token=await jwt({ token:{id:'account',sessionKind:'web',webSessionId:'00000000-0000-4000-8000-000000000001'},
    user:undefined!,trigger:'update',session:{sessionKind:'desktop'} });
  expect(token).toBeNull();
  expect(readWebSession).toHaveBeenLastCalledWith('00000000-0000-4000-8000-000000000001','account');
});

it('creates a server-owned activity record for a fresh browser sign-in', async () => {
  const config=await getAuthConfiguration();
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({ id:'account',name:'Account',email:profileEmail,
    role:'user',status:'active',hasSuperAdmin:true });
  const token=await config.callbacks!.jwt!({ token:{},user:{id:'account',role:'user',status:'active'} });
  expect(createWebSession).toHaveBeenLastCalledWith('account');
  expect(token).toMatchObject({sessionKind:'web',webSessionId:'00000000-0000-4000-8000-000000000001'});
  expect(config.session?.maxAge).toBe(3*86400);
});

it('keeps native sign-ins on their existing session policy without creating a web activity record', async () => {
  const factory=jest.mocked(NextAuth).mock.calls[0][0];
  const config=typeof factory==='function'?await factory(new NextRequest('https://panel.example/api/auth/session',
    {headers:{'user-agent':'Chrome/140 Electron/39.0.0'}})):factory;
  jest.mocked(createWebSession).mockClear(); jest.mocked(readWebSession).mockClear();
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({id:'account',name:'Account',email:profileEmail,
    role:'user',status:'active',hasSuperAdmin:true});
  expect(await config.callbacks!.jwt!({token:{},user:{id:'account',role:'user',status:'active'}}))
    .toMatchObject({sessionKind:'desktop',webSessionId:undefined});
  expect(config.session?.maxAge).toBe(2*86400);
  expect(createWebSession).not.toHaveBeenCalled(); expect(readWebSession).not.toHaveBeenCalled();
});

it('revokes the activity record for raw Auth.js sign-out as well as the panel action', async () => {
  const config=await getAuthConfiguration();
  await config.events!.signOut!({token:{id:'account',sessionKind:'web',webSessionId:'00000000-0000-4000-8000-000000000001'}});
  expect(revokeWebSession).toHaveBeenLastCalledWith('00000000-0000-4000-8000-000000000001','account');
});

it('rejects pending sessions in privileged action guards', async () => {
  mockAuth.mockResolvedValue(pendingSession);
  const privileged = jest.fn();
  await expect(runAuthenticatedAdminServerAction(privileged))
    .rejects.toThrow('Unauthorized');
  await expect(getUsersAction()).rejects.toThrow('Unauthorized');
  expect(privileged).not.toHaveBeenCalled();
});

it('requires completed verification in API session checks', async () => {
  mockAuth.mockResolvedValue(pendingSession);
  await expect(isSessionAuthorized('upload')).resolves.toBe(false);
  mockAuth.mockResolvedValue(verifiedSession);
  await expect(isSessionAuthorized('upload')).resolves.toBe(true);
});

it.each([SignInPage, SignUpPage])('limits the auth Home link to public access on %p', async page => {
  mockAuth.mockResolvedValue(null);
  for (const siteVisibility of ['private', 'public'] as const) {
    jest.mocked(getPageAccessForAuthorization).mockResolvedValue({
      ...openPageAccess,
      siteAccess: { ...openPageAccess.siteAccess, siteVisibility },
    });
    const result = await page({ searchParams: Promise.resolve({}) });
    const link = Children.toArray(result.props.children).find(
      child => isValidElement(child) && child.type === AuthHomeLink,
    );
    expect(isValidElement<{ siteVisibility: typeof siteVisibility }>(link)).toBe(true);
    if (!isValidElement<{ siteVisibility: typeof siteVisibility }>(link)) throw new Error('Missing shared Home policy');
    expect(link.props.siteVisibility).toBe(siteVisibility);
    const rendered = await AuthHomeLink(link.props);
    if (siteVisibility === 'private') expect(rendered).toBeNull();
    else expect(rendered?.props.href).toBe('/');
  }
});

it.each(['/terms', '/privacy'])('allows anonymous legal reads before setup at %s', async pathname => {
  jest.mocked(getPageAccessForAuthorization).mockRejectedValue(new Error('Database unavailable'));
  for (const method of ['GET', 'HEAD']) {
    await expect(routeAuthorization({ auth: null,
      request: new NextRequest(`https://panel.example${pathname}`, { method }),
    })).resolves.toBe(true);
  }
  expect(getPageAccessForAuthorization).not.toHaveBeenCalled();
});

it.each(['/terms/private', '/privacy-other'])('keeps unrelated private routes protected at %s', async pathname => {
  jest.mocked(getPageAccessForAuthorization).mockResolvedValue({
    ...openPageAccess,
    siteAccess: { ...openPageAccess.siteAccess, siteVisibility: 'private' },
  });
  const response = await routeAuthorization({ auth: null,
    request: new NextRequest(`https://panel.example${pathname}`),
  }) as Response;
  expect(new URL(response.headers.get('location')!).pathname).toBe('/sign-in');
});

it('keeps a pending session on the exact verification route', async () => {
  const request = new NextRequest('https://panel.example/verify-login');
  await expect(routeAuthorization({ auth: pendingSession, request }))
    .resolves.toBe(true);

  const otherPage = new NextRequest('https://panel.example/verify-login-other');
  const result = await routeAuthorization({
    auth: pendingSession,
    request: otherPage,
  }) as Response;
  expect(new URL(result.headers.get('location')!).pathname).toBe('/verify-login');
});

it('passes an existing callback through pending sign-in and verified MFA', async () => {
  const query = new URLSearchParams({ callbackUrl: destination });
  const pending = await routeAuthorization({
    auth: pendingSession,
    request: new NextRequest(`https://panel.example/sign-in?${query}`),
  }) as Response;
  const verificationUrl = new URL(pending.headers.get('location')!);
  expect(verificationUrl.pathname).toBe('/verify-login');
  expect(verificationUrl.searchParams.get('callbackUrl')).toBe(destination);

  const verified = await routeAuthorization({
    auth: verifiedSession,
    request: new NextRequest(verificationUrl),
  }) as Response;
  expect(verified.headers.get('location')).toBe(`https://panel.example${destination}`);
});

it('preserves the callback query through canonical admin navigation', async () => {
  const result = await routeAuthorization({
    auth: verifiedSession,
    request: new NextRequest('https://panel.example/admin?page=2'),
  }) as Response;
  expect(result.headers.get('location'))
    .toBe('https://panel.example/admin/media?page=2');
});

it.each([VerifyLoginPage])(
  'returns an already-verified auth page visitor to the requested destination',
  async (page) => {
    mockAuth.mockResolvedValue(verifiedSession);
    const searchParams = Promise.resolve({ callbackUrl: destination });
    await expect(page({ searchParams })).rejects.toMatchObject({
      digest: `NEXT_REDIRECT;replace;${destination};307;`,
    });
  },
);

it('falls back when the callback would reopen an authentication screen', async () => {
  mockAuth.mockResolvedValue(verifiedSession);
  const searchParams = Promise.resolve({ callbackUrl: '/verify-login' });
  await expect(SignInPage({ searchParams })).rejects.toMatchObject({
    digest: 'NEXT_REDIRECT;replace;/;307;',
  });
});

it.each(['user', 'admin', 'superadmin'] as const)(
  'redirects a signed-in %s from sign-in to the default home page',
  async role => {
    mockAuth.mockResolvedValue({
      ...verifiedSession, user: { ...verifiedSession.user, role },
    });
    for (const callbackUrl of [undefined, destination, '/sign-in']) {
      await expect(SignInPage({ searchParams: Promise.resolve({ callbackUrl }) }))
        .rejects.toMatchObject({ digest: 'NEXT_REDIRECT;replace;/;307;' });
    }
  },
);

it.each(['user', 'admin', 'superadmin'] as const)(
  'uses home as the default after verification for %s',
  async role => {
    const session = { ...verifiedSession, user: { ...verifiedSession.user, role } };
    mockAuth.mockResolvedValue(session);
    await expect(VerifyLoginPage({ searchParams: Promise.resolve({}) }))
      .rejects.toMatchObject({ digest: 'NEXT_REDIRECT;replace;/;307;' });
    const response = await routeAuthorization({ auth: session,
      request: new NextRequest('https://panel.example/verify-login') }) as Response;
    expect(response.headers.get('location')).toBe('https://panel.example/');
  },
);

it('keeps SMS selectable after the initial email send fails', async () => {
  jest.mocked(verifyPassword).mockResolvedValue({
    id: 'account',
    email: 'account@example.com',
    twoFactorEnabled: true,
    mobileVerified: true,
    mobileNumber: '+94771234567',
  } as AppUser);
  jest.mocked(sendVerificationEmail).mockRejectedValueOnce(new Error('offline'));
  const form = new FormData();
  form.set('email', 'account@example.com');
  form.set('password', 'TestPassword1');

  expect(parseTwoFactorResponse(await signInAction(undefined, form))).toEqual({
    state: KEY_2FA_REQUIRED,
    preferred: 'email',
    available: ['email', 'sms'],
    error: expect.stringContaining('choose another verification method'),
  });
});

it('checks registered passkeys only after a valid password requires verification, before sending email', async () => {
  jest.mocked(verifyPassword).mockResolvedValue({ id: 'account', email: 'account@example.com', twoFactorEnabled: true } as AppUser);
  jest.mocked(getUserPasskeys).mockResolvedValue([{ rpId: 'panel.example' }] as any);
  const form = new FormData();form.set('email','account@example.com');form.set('password','TestPassword1');
  expect(await signInAction(undefined,form)).toMatchObject({ state: KEY_2FA_REQUIRED, preferred: 'email', hasPasskeys: true });
  expect(sendVerificationEmail).not.toHaveBeenCalled();
  form.set('twoFactorMethod','email');form.set('intent','resend-2fa');
  expect(parseTwoFactorResponse(await signInAction(undefined,form))?.state).toBe(KEY_2FA_CODE_SENT);
  expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
  expect(getUserPasskeys).toHaveBeenCalledTimes(1);
});

it.each([false, true])('checks the password once while Auth.js still verifies a supplied second factor: %s', async twoFactorEnabled => {
  const provider = (await getAuthConfiguration())
    .providers[0];
  if (!('authorize' in provider) || typeof provider.authorize !== 'function') {
    throw new Error('Expected a credentials provider');
  }
  const account = { id: 'account', email: 'account@example.test', twoFactorEnabled } as AppUser;
  const request = new Request('https://media.example/api/auth/callback/credentials');
  const passwordCheck = jest.mocked(verifyPassword).mockResolvedValue(account);
  const form = new FormData();
  form.set('email', account.email);
  form.set('password', 'TestPassword1');
  if (twoFactorEnabled) {
    form.set('twoFactorMethod', 'email');
    form.set('twoFactorCode', 'invalid');
    jest.mocked(verifyCode).mockRejectedValueOnce(new Error('Invalid verification code'));
  }
  mockSignIn.mockImplementation(async (_provider, credentials) => {
    if (!(await provider.authorize(credentials, request))) { throw new Error(KEY_CREDENTIALS_SIGN_IN_ERROR); }
  });
  await expect(signInAction(undefined, form)).resolves.toBe(twoFactorEnabled
    ? KEY_CREDENTIALS_SIGN_IN_ERROR : KEY_CREDENTIALS_SUCCESS);
  expect(passwordCheck).toHaveBeenCalledTimes(1);
  expect(verifyCode).toHaveBeenCalledTimes(twoFactorEnabled ? 1 : 0);

  passwordCheck.mockResolvedValueOnce(undefined);
  await expect(provider.authorize(Object.fromEntries(form), request)).resolves.toBeNull();
  expect(passwordCheck).toHaveBeenCalledTimes(2);
});

it('keeps email available and invalidates the stale step after failed SMS resend', async () => {
  const mobileNumber = '+94771234567';
  const user = {
    id: 'account', email: 'account@example.com', mobileVerified: true,
    mobileNumber, twoFactorEnabled: true,
  } as AppUser;
  mockAuth.mockResolvedValue(pendingSession);
  jest.mocked(findUserById).mockResolvedValueOnce(user);
  jest.mocked(createSmsVerificationCode)
    .mockResolvedValueOnce({ mobileNumber, code: '123456' });
  jest.mocked(sendSmsVerificationCode)
    .mockRejectedValueOnce(new Error('SMS unavailable'));
  const form = new FormData();
  form.set('twoFactorMethod', 'sms');
  form.set('intent', 'resend-2fa');
  form.set('twoFactorCode', '654321');

  const result = await completePendingSignInVerificationAction(undefined, form);
  expect(parseTwoFactorResponse(result)).toEqual({
    state: KEY_2FA_REQUIRED,
    preferred: 'sms',
    available: ['email', 'sms'],
    error: expect.stringContaining('choose another verification method'),
  });
});

it.each([undefined, 'resend-2fa'])(
  'keeps a previous code usable when login delivery is throttled (%p)', async intent => {
  jest.mocked(verifyPassword).mockResolvedValue({
    id: 'account', email: 'account@example.com', twoFactorEnabled: true,
  } as AppUser);
  jest.mocked(createVerificationCode)
    .mockRejectedValueOnce(new VerificationCodeCooldownError());
  const form = new FormData();
  form.set('email', 'account@example.com');
  form.set('password', 'TestPassword1');
  if (intent) { form.set('intent', intent); }

  expect(parseTwoFactorResponse(await signInAction(undefined, form))).toEqual({
    state: KEY_2FA_CODE_AVAILABLE,
    preferred: 'email',
    available: ['email'],
    error: expect.stringContaining('previous code may still work'),
  });
  expect(sendVerificationEmail).not.toHaveBeenCalled();
  },
);

it('returns a neutral resend response before looking up account state', async () => {
  const form = new FormData();
  form.set('email', 'pending@example.com');
  await expect(resendSignUpVerificationAction(undefined, form))
    .resolves.toBe(SIGNUP_VERIFICATION_REQUESTED);
  expect(findUserByEmail).not.toHaveBeenCalled();
  expect(sendVerificationEmail).not.toHaveBeenCalled();

  await mockAfter.mock.calls[0][0]();
  expect(findUserByEmail).toHaveBeenCalledWith('pending@example.com');
  expect(sendVerificationEmail).not.toHaveBeenCalled();

  jest.mocked(findUserByEmail).mockResolvedValue({
    id: 'account', email: 'pending@example.com', status: 'active',
    email_verified: false,
  } as Awaited<ReturnType<typeof findUserByEmail>>);
  await expect(resendSignUpVerificationAction(undefined, form))
    .resolves.toBe(SIGNUP_VERIFICATION_REQUESTED);
  await mockAfter.mock.calls[1][0]();
  expect(sendVerificationEmail).toHaveBeenCalledWith(expect.objectContaining({
    email: 'pending@example.com', purpose: 'signup',
  }));
});

it('replaces stale verification delivery status and clears the entered code', async () => {
  render(<VerifyEmailForm
    initialEmail="pending@example.com"
    initialDeliveryFailed
  />);
  expect(screen.getByRole('alert').textContent).toContain('could not be sent');
  const codeField = () => screen.getByLabelText<HTMLInputElement>('Verification code');
  fireEvent.change(codeField(), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Resend verification code' }));

  expect(await screen.findByText(SIGNUP_VERIFICATION_REQUESTED)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(codeField().value).toBe(''));

  fireEvent.change(codeField(), { target: { value: '987654' } });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'different@example.com' },
  });
  expect(screen.queryByText(SIGNUP_VERIFICATION_REQUESTED)).toBeNull();
  expect(codeField().value).toBe('');
});

it('submits the displayed verification email and code through the native form', () => {
  render(<VerifyEmailForm initialEmail="pending@example.com" />);
  fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
  const form = screen.getByRole('button', { name: 'Verify account' }).closest('form')!;
  const data = new FormData(form);
  expect(data.get('email')).toBe('pending@example.com');
  expect(data.get('code')).toBe('123456');
});

it('includes the email, code and new password in the reset form submission', () => {
  render(<PasswordResetForm initialEmail="pending@example.com" codeSent />);
  fireEvent.change(screen.getByLabelText('Reset code'), { target: { value: '123456' } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewPassword123' } });
  const form = screen.getByRole('button', { name: 'Reset password' }).closest('form')!;
  const data = new FormData(form);
  expect([data.get('email'), data.get('code'), data.get('password')]).toEqual(['pending@example.com', '123456', 'NewPassword123']);
});

const profileEmail = 'current@example.com';
const requestedProfileEmail = 'new@example.com';
const emailChangeForm = () => {
  const form = new FormData();
  form.set('name', 'Current user');
  form.set('email', requestedProfileEmail);
  form.set('code', '123456');
  return form;
};

const mockProfileUser = (googleLinked = false) => {
  mockAuth.mockResolvedValue(verifiedSession);
  jest.mocked(findUserById).mockResolvedValue({
    id: verifiedSession.user!.id,
    name: 'Current user',
    email: profileEmail,
    googleLinked,
    emailVerified: true,
  } as AppUser);
};

it('requires the verified profile flow before requesting a new email', async () => {
  mockProfileUser();
  await expect(saveProfileAction(undefined, emailChangeForm())).resolves.toBe('Use Change email and verify your identity first.');
  expect(updateUser).not.toHaveBeenCalled();
  expect(createVerificationCode).not.toHaveBeenCalled();
  expect(completeProfileEmailChange).not.toHaveBeenCalled();
});

it('keeps a Google-managed email read-only on the server', async () => {
  mockProfileUser(true);
  await expect(saveProfileAction(undefined, emailChangeForm()))
    .resolves.toBe('Your email address is managed by Google');
  expect(updateUser).not.toHaveBeenCalled();
  expect(createVerificationCode).not.toHaveBeenCalled();
});

it('does not let an older email confirmation form bypass identity verification', async () => {
  mockProfileUser();
  await expect(confirmProfileEmailChangeAction(undefined, emailChangeForm())).resolves.toBe('Open Profile and verify your identity to change this setting.');
  expect(verifyCode).not.toHaveBeenCalled();
  expect(completeProfileEmailChange).not.toHaveBeenCalled();
});

it.each([
  ['another@example.com', true, 'account'],
  [profileEmail, false, 'account'],
  [profileEmail, true, 'other-account'],
] as const)('does not switch sessions while linking to %s', async (email, emailVerified, userId) => {
  jest.mocked(getGoogleAccountLink).mockResolvedValue({
    userId: 'account', email: profileEmail, expires: Date.now() + 60_000,
  });
  mockAuth.mockResolvedValue({
    ...verifiedSession, user: { ...verifiedSession.user, id: userId, email: profileEmail },
  });

  await expect(googleCallback({
    user: {},
    account: { provider: 'google', type: 'oidc', providerAccountId: 'google-id' },
    profile: { email, email_verified: emailVerified, sub: 'google-id' },
  })).resolves.toBe('/profile?googleLink=unmatched');
  expect(clearGoogleAccountLink).toHaveBeenCalledTimes(1);
});

it('accepts the matched verified Google email for the initiating session', async () => {
  jest.mocked(getGoogleAccountLink).mockResolvedValue({
    userId: 'account', email: profileEmail, expires: Date.now() + 60_000,
  });
  mockAuth.mockResolvedValue({
    ...verifiedSession, user: { ...verifiedSession.user, email: profileEmail },
  });

  await expect(googleCallback({
    user: {},
    account: { provider: 'google', type: 'oidc', providerAccountId: 'google-id' },
    profile: { email: profileEmail, email_verified: true, sub: 'google-id' },
  })).resolves.toBe(true);
  expect(clearGoogleAccountLink).not.toHaveBeenCalled();
});

it.each(['active', 'disabled'] as const)('checks the matching %s Google account', async status => {
  const lookup = jest.mocked(getGoogleSignInState).mockResolvedValue({
    installed: true,
    account: {
      id: 'account', email: profileEmail, google_sub: 'google-id',
      google_linked: true, status, email_verified: true,
    },
  });
  await expect(googleCallback({
    user: {},
    account: { provider: 'google', type: 'oidc', providerAccountId: 'google-id' },
    profile: { email: profileEmail, email_verified: true, sub: 'google-id' },
  })).resolves.toBe(status === 'active');
  expect(lookup).toHaveBeenCalledWith('google-id', profileEmail);
  expect(lookup).toHaveBeenCalledTimes(1);
});

it('routes closed Google registrations to the shared sign-in design', async () => {
  jest.mocked(getGoogleSignInState).mockResolvedValue({ installed: true, account: null });
  jest.mocked(getSiteAccessSettingsForAuthorization).mockResolvedValue({ ...openPageAccess.siteAccess, newRegistrationsEnabled: false });
  await expect(googleCallback({ user: {},
    account: { provider: 'google', type: 'oidc', providerAccountId: 'new-google' },
    profile: { email: 'new@example.test', email_verified: true, sub: 'new-google' },
  })).resolves.toBe('/sign-in/error?error=RegistrationDisabled');
  expect(upsertGoogleUser).not.toHaveBeenCalled();
  expect((await getAuthConfiguration()).pages?.error).toBe('/sign-in/error');
});

it('does not establish a Google session for a new or existing pending registration', async () => {
  jest.mocked(getGoogleSignInState).mockResolvedValueOnce({ installed: true, account: null });
  jest.mocked(upsertGoogleUser).mockResolvedValueOnce({ status: 'disabled', registrationApproval: 'pending' } as AppUser);
  const attempt = { user: {}, account: { provider: 'google', type: 'oidc' as const, providerAccountId: 'new-google' },
    profile: { email: 'new@example.test', email_verified: true, sub: 'new-google' } };
  await expect(googleCallback(attempt)).resolves.toBe('/sign-in/error?error=ApprovalPending');
  jest.mocked(upsertGoogleUser).mockClear();
  jest.mocked(getGoogleSignInState).mockResolvedValueOnce({ installed: true,
    account: { id: 'pending', email: 'new@example.test', status: 'disabled', registration_approval: 'pending', google_sub: 'new-google', google_linked: true, email_verified: true } });
  await expect(googleCallback(attempt)).resolves.toBe('/sign-in/error?error=ApprovalPending');
  expect(upsertGoogleUser).not.toHaveBeenCalled();
});

it('does not start a second login challenge after a verified Google connection',async()=>{
  const jwt=(await getAuthConfiguration()).callbacks!.jwt!;
  const account={id:'account',email:profileEmail,name:'Account',role:'user',status:'active'} as const;
  jest.mocked(getGoogleAccountLink).mockResolvedValue({userId:'account',email:profileEmail,expires:Date.now()+60000});
  jest.mocked(upsertGoogleUser).mockResolvedValueOnce({...account,twoFactorEnabled:true,loginVerificationNonce:'verified:earlier-login'} as AppUser);
  jest.mocked(findUserSessionStateById).mockResolvedValueOnce({...account,hasSuperAdmin:true,loginVerificationNonce:'verified:earlier-login'});
  const token=await jwt({token:{},user:{},account:{provider:'google',type:'oidc',providerAccountId:'google-id'},profile:{email:profileEmail,sub:'google-id'}});
  expect(upsertGoogleUser).toHaveBeenLastCalledWith(expect.objectContaining({startLoginVerification:false,expectedLinkUserId:'account'}));
  expect(token).toMatchObject({id:'account',twoFactorPending:false});
});

it.each(['test-nonce', 'newer-nonce', undefined])(
  'validates the persisted Google challenge against the current session state (%s)',
  async storedNonce => {
    const jwt = (await getAuthConfiguration()).callbacks!.jwt!;
    const account = { id: 'account', email: profileEmail, name: 'Account',
      role: 'user', status: 'active' } as const;
    const loginVerificationNonce = storedNonce === undefined ? undefined : 'test-nonce';
    jest.mocked(upsertGoogleUser).mockResolvedValueOnce({
      ...account, twoFactorEnabled: Boolean(loginVerificationNonce), loginVerificationNonce,
    } as AppUser);
    jest.mocked(findUserSessionStateById).mockResolvedValueOnce({
      ...account, hasSuperAdmin: true, loginVerificationNonce: storedNonce,
    });

    const token = await jwt({
      token: {},
      user: {},
      account: { provider: 'google', type: 'oidc', providerAccountId: 'google-id' },
      profile: { email: profileEmail, sub: 'google-id' },
    });

    expect(upsertGoogleUser).toHaveBeenLastCalledWith(expect.objectContaining({
      startLoginVerification: true,
    }));
    const pending = storedNonce === 'test-nonce';
    expect(token).toMatchObject({
      id: storedNonce === 'newer-nonce' ? undefined : account.id,
      twoFactorPending: pending,
      loginVerificationNonce: pending ? storedNonce : undefined,
    });
  },
);

it('starts validating the sign-in session before the site access read finishes', async () => {
  let finishAccess!: (value: typeof openPageAccess) => void;
  jest.mocked(getPageAccessForAuthorization).mockReturnValueOnce(new Promise(resolve => {
    finishAccess = resolve;
  }));
  mockAuth.mockResolvedValueOnce(verifiedSession);
  const pending = SignInPage({ searchParams: Promise.resolve({}) });
  const redirect = expect(pending).rejects.toMatchObject({
    digest: 'NEXT_REDIRECT;replace;/;307;',
  });
  try {
    await waitFor(() => expect(mockAuth).toHaveBeenCalledTimes(1));
  } finally {
    finishAccess(openPageAccess);
    await redirect;
  }
});

it('uses the setup redirect even if the concurrent sign-in session lookup fails', async () => {
  jest.mocked(getPageAccessForAuthorization).mockResolvedValueOnce({
    ...openPageAccess, hasSuperAdmin: false,
  });
  mockAuth.mockRejectedValueOnce(new Error('Session read failed'));
  await expect(SignInPage({ searchParams: Promise.resolve({}) })).rejects.toMatchObject({
    digest: 'NEXT_REDIRECT;replace;/setup;307;',
  });
});

it('surfaces a sign-in session error after confirming setup is complete', async () => {
  const error = new Error('Session read failed');
  mockAuth.mockRejectedValueOnce(error);
  await expect(SignInPage({ searchParams: Promise.resolve({}) })).rejects.toBe(error);
});

it('keeps public sign-up disabled when registrations are closed', async () => {
  jest.mocked(getPageAccessForAuthorization).mockResolvedValueOnce({
    ...openPageAccess,
    siteAccess: { ...openPageAccess.siteAccess, newRegistrationsEnabled: false },
  });
  await expect(SignUpPage()).rejects.toMatchObject({
    digest: expect.stringContaining('/sign-in'),
  });
  expect(mockAuth).not.toHaveBeenCalled();
});

it('keeps the sign-up callback on a private site with closed registrations', async () => {
  jest.mocked(getPageAccessForAuthorization).mockResolvedValueOnce({
    ...openPageAccess,
    siteAccess: {
      ...openPageAccess.siteAccess, siteVisibility: 'private', newRegistrationsEnabled: false,
    },
  });
  await expect(SignUpPage({ searchParams: Promise.resolve({ from: 'home' }) }))
    .rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/sign-in?callbackUrl=%2Fsign-up%3Ffrom%3Dhome;307;',
    });
  expect(mockAuth).not.toHaveBeenCalled();
});

it('offers the same verification methods from the account flags', async () => {
  mockAuth.mockResolvedValue(pendingSession);
  jest.mocked(getUserLoginVerificationOptions)
    .mockResolvedValueOnce({ authenticator: true, sms: true });
  const page = await VerifyLoginPage({ searchParams: Promise.resolve({}) });
  expect(page.props.children.props).toMatchObject({
    defaultMethod: 'authenticator', availableMethods: ['authenticator', 'email', 'sms'],
  });
  expect(getUserLoginVerificationOptions).toHaveBeenCalledWith('account');
});
