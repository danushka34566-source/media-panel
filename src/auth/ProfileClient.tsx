'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import {
  ArrowUpRight,
  Check,
  Fingerprint,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Pencil,
  RotateCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserRound,
} from 'lucide-react';
import type {
  PublicKeyCredentialRequestOptionsJSON,
  PublicKeyCredentialCreationOptionsJSON,
} from 'simplewebauthn-browser';
import { useAppState } from '@/app/AppState';
import { SWR_KEYS } from '@/swr';
import { toastSuccess } from '@/toast';
import UserAvatar from '@/components/UserAvatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import AuthCodeField from './AuthCodeField';
import AuthEntryLayout from './AuthEntryLayout';
import AuthVerificationMethodPicker from './AuthVerificationMethodPicker';
import { useAppText } from '@/i18n/state/client';
import { cn } from '@/lib/utils';
import {
  canUsePasskeys,
  passkeyErrorMessage,
  passkeyRequest,
} from './passkey-client';
import { linkGoogleAccountAction, saveProfileAction } from './actions';
import type {
  ProfileSecurityState,
  ProfileUser,
  SecurityIntent,
  SecurityMethod,
} from './profile-types';
import type { UserPasskey } from './passkey-types';
import WebSessionPreferences from './WebSessionPreferences';

class ProfileRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
const endpoint = '/api/v1/account/security';
async function securityRequest<T>(
  path = '',
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(endpoint + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json();
  if (!response.ok)
    throw new ProfileRequestError(
      data.error || 'Could not update account security. Please try again.',
      response.status,
    );
  return data;
}
const methodInfo = {
  passkey: { label: 'Passkey', Icon: Fingerprint },
  authenticator: { label: 'Authenticator', Icon: ShieldCheck },
  email: { label: 'Email', Icon: Mail },
  sms: { label: 'Mobile', Icon: Smartphone },
};
type Change = {
  intent: SecurityIntent;
  action?: 'add' | 'rename' | 'remove';
  key?: UserPasskey;
  enabled?: boolean;
};
type Challenge = {
  id: string;
  method: SecurityMethod;
  options?: PublicKeyCredentialRequestOptionsJSON;
};
type Setup = { secret?: string; uri?: string; target?: string };
const titles: Record<SecurityIntent, string> = {
  password: 'Change password',
  'two-factor': 'Two-factor authentication',
  authenticator: 'Authenticator app',
  mobile: 'Mobile verification',
  email: 'Change email',
  username: 'Change username',
  google: 'Disconnect Google',
  passkeys: 'Passkeys',
};
const subscribeCapabilities = () => () => {};
function SettingRow({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={title}
      className="flex min-w-0 items-start gap-3 py-5 sm:items-center sm:gap-4"
    >
      <span className="mt-1 shrink-0 text-muted-foreground sm:mt-0">
        {icon}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <div className="text-sm leading-relaxed text-muted-foreground">
          {description}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="grid scroll-mt-24 gap-3 py-9 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10"
    >
      <header className="flex flex-col gap-1.5">
        <h2 className="text-base font-medium">{title}</h2>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      </header>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
export default function ProfileClient({
  user: initialUser,
  googleSignInEnabled = false,
  googleLinkUnmatched = false,
  connectedPanels = false,
  accountLinked = false,
}: {
  user: ProfileUser;
  googleSignInEnabled?: boolean;
  googleLinkUnmatched?: boolean;
  connectedPanels?: boolean;
  accountLinked?: boolean;
}) {
  const router = useRouter(),
    { mutate: mutateGlobal } = useSWRConfig();
  const appText = useAppText();
  const { videoPreviewMode = 'smart', setVideoPreviewMode } = useAppState();
  const {
    data,
    error: loadError,
    mutate,
    isLoading,
  } = useSWR<ProfileSecurityState>(
    ['PROFILE_SECURITY', initialUser.id],
    () => securityRequest(),
    { revalidateOnFocus: false },
  );
  const user = data?.user ?? initialUser;
  const [modal, setModal] = useState<'profile' | 'keys' | 'security'>();
  const [change, setChange] = useState<Change>();
  const activeChange = useRef<Change | undefined>(undefined);
  const [stage, setStage] = useState<
    'verify' | 'edit' | 'confirm' | 'google-consent' | 'google-password'
  >('verify');
  const [factorVerified, setFactorVerified] = useState(false);
  const [proof, setProof] = useState(''),
    [challenge, setChallenge] = useState<Challenge>();
  const [method, setMethod] = useState<SecurityMethod>('passkey');
  const [busy, setBusy] = useState<string>(),
    busyRef = useRef(false);
  const [error, setError] = useState<string>();
  const [restart, setRestart] = useState(false);
  const [code, setCode] = useState(''),
    [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState('');
  const [target, setTarget] = useState(''),
    [keyName, setKeyName] = useState('');
  const [setup, setSetup] = useState<Setup>(),
    [qr, setQr] = useState<string>();
  const [resendAt, setResendAt] = useState(0),
    [clock, setClock] = useState(0);
  const supported = useSyncExternalStore(
    subscribeCapabilities,
    canUsePasskeys,
    () => false,
  );
  const [firstName, setFirstName] = useState(''),
    [lastName, setLastName] = useState(''),
    [username, setUsername] = useState(''),
    [photo, setPhoto] = useState('');
  const fileRef = useRef<HTMLInputElement>(null),
    codeRef = useRef<HTMLInputElement>(null),
    opener = useRef<HTMLElement | null>(null);
  const methods = (data?.methods ?? []).filter(
    (option) => option !== 'passkey' || supported,
  );
  useEffect(() => {
    if (!modal || !resendAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [modal, resendAt]);
  useEffect(() => {
    if ((challenge && method !== 'passkey') || stage === 'confirm')
      codeRef.current?.focus();
  }, [challenge, method, stage]);
  useEffect(() => {
    let current = true;
    if (setup?.uri)
      void import('qrcode')
        .then(({ toDataURL }) =>
          toDataURL(setup.uri!, { width: 208, margin: 1 }),
        )
        .then((value) => {
          if (current) setQr(value);
        })
        .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [setup?.uri]);
  function clear() {
    setRestart(false);
    setFactorVerified(false);
    setProof('');
    setChallenge(undefined);
    setCode('');
    setPassword('');
    setConfirmation('');
    setTarget('');
    setKeyName('');
    setSetup(undefined);
    setQr(undefined);
    setError(undefined);
    setResendAt(0);
    setStage('verify');
  }
  function close() {
    if (busyRef.current) return;
    setModal(undefined);
    activeChange.current = undefined;
    clear();
  }
  async function run(id: string, operation: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(id);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'TimeoutError'
          ? 'This request took too long. Please try again.'
          : passkeyErrorMessage(cause).replaceAll(
              'sign-in method',
              'verification method',
            ),
      );
      if (cause instanceof ProfileRequestError && cause.status === 403) {
        setRestart(true);
        void mutate();
      }
    } finally {
      busyRef.current = false;
      setBusy(undefined);
    }
  }
  async function saved(message: string) {
    setModal(undefined);
    activeChange.current = undefined;
    clear();
    toastSuccess(message);
    await Promise.allSettled([mutate(), mutateGlobal(SWR_KEYS.GET_AUTH)]);
    router.refresh();
  }
  function openProfile() {
    opener.current = document.activeElement as HTMLElement;
    clear();
    setFirstName(user.firstName ?? '');
    setLastName(user.lastName ?? '');
    setUsername(user.username ?? '');
    setPhoto(user.profileImageUrl ?? '');
    setModal('profile');
  }
  function openKeys() {
    opener.current = document.activeElement as HTMLElement;
    clear();
    setModal('keys');
  }
  async function identityVerified(token: string, verified = true) {
    setFactorVerified(verified);
    setProof(token);
    setCode('');
    setChallenge(undefined);
    setStage('edit');
    const current = activeChange.current!;
    if (current.intent === 'email' && user.googleLinked) {
      setStage('google-consent');
      return;
    }
    if (current.intent === 'authenticator' && current.action !== 'remove') {
      const result = await securityRequest<Setup>('', 'PATCH', {
        intent: current.intent,
        proof: token,
        stage: 'prepare',
        values: {},
      });
      setSetup(result);
      setStage('confirm');
    }
  }
  async function selectMethod(
    next: SecurityMethod,
    intent = activeChange.current!.intent,
    resend = false,
  ) {
    if (
      next === method &&
      challenge &&
      (next === 'email' || next === 'sms') &&
      Date.now() < resendAt
    )
      return;
    await run(resend ? 'verification-resend' : 'verification', async () => {
      setMethod(next);
      if (!resend) {
        setCode('');
        setChallenge(undefined);
      }
      setStage('verify');
      const start = await securityRequest<Challenge>('/verification', 'POST', {
        intent,
        method: next,
      });
      setCode('');
      setChallenge(start);
      if (next === 'email' || next === 'sms') {
        setClock(Date.now());
        setResendAt(Date.now() + 60000);
      }
      if (next === 'passkey') {
        try {
          const { startAuthentication } =
            await import('simplewebauthn-browser');
          const response = await startAuthentication({
            optionsJSON: start.options!,
          });
          const result = await securityRequest<{ proof: string }>(
            '/verification',
            'PATCH',
            { id: start.id, response },
          );
          await identityVerified(result.proof);
        } catch (cause) {
          setChallenge(undefined);
          throw cause;
        }
      }
    });
  }
  function openSecurity(next: Change) {
    if (busyRef.current) return;
    if (!modal) opener.current = document.activeElement as HTMLElement;
    clear();
    activeChange.current = next;
    setChange(next);
    setModal('security');
    setKeyName(next.key?.name ?? '');
    if (data?.verificationRequired) {
      const preferred = methods[0];
      if (preferred) void selectMethod(preferred, next.intent);
      else
        setError(
          'Use a browser that supports your configured verification methods.',
        );
    } else
      void run('authorization', async () => {
        const grant = await securityRequest<{
          proof?: string;
          required?: boolean;
        }>('/verification', 'POST', { intent: next.intent });
        if (grant.proof) await identityVerified(grant.proof, false);
        else {
          await mutate();
          throw new Error(
            'Your account now requires verification. Choose a method to continue.',
          );
        }
      });
  }
  async function verify(event: FormEvent) {
    event.preventDefault();
    await run('verify-code', async () => {
      const result = await securityRequest<{ proof: string }>(
        '/verification',
        'PATCH',
        {
          id: challenge!.id,
          code,
        },
      );
      await identityVerified(result.proof);
    });
  }
  async function submitChange(event: FormEvent) {
    event.preventDefault();
    await run('save', async () => {
      const current = activeChange.current!;
      if (
        current.intent === 'email' &&
        (stage === 'google-consent' || stage === 'google-password')
      ) {
        if (stage === 'google-consent' && !user.hasPassword) {
          setStage('google-password');
          return;
        }
        await securityRequest('', 'PATCH', {
          intent: 'email',
          proof,
          stage: 'disconnect',
          values: {
            disconnectGoogle: true,
            password,
            confirmPassword: confirmation,
          },
        });
        setPassword('');
        setConfirmation('');
        setStage('edit');
        await Promise.allSettled([mutate(), mutateGlobal(SWR_KEYS.GET_AUTH)]);
        return;
      }
      if (current.intent === 'passkeys') {
        if (current.action === 'add') {
          const { options, challengeId } = await passkeyRequest<{
            options: PublicKeyCredentialCreationOptionsJSON;
            challengeId: string;
          }>('registration', 'POST', {}, proof);
          const { startRegistration } = await import('simplewebauthn-browser');
          const response = await startRegistration({ optionsJSON: options });
          await passkeyRequest(
            'registration/verification',
            'POST',
            { challengeId, response, name: keyName.trim() },
            proof,
          );
        } else
          await passkeyRequest(
            current.key!.id,
            current.action === 'remove' ? 'DELETE' : 'PATCH',
            current.action === 'rename' ? { name: keyName.trim() } : undefined,
            proof,
          );
      } else if (current.intent === 'google' && current.action === 'add') {
        const form = new FormData();
        form.set('securityProof', proof);
        await linkGoogleAccountAction(form);
        return;
      } else {
        const values =
          current.intent === 'username'
            ? { username: target }
            : current.intent === 'password'
              ? { password, confirmPassword: confirmation }
              : current.intent === 'two-factor'
                ? { enabled: current.enabled }
                : current.intent === 'mobile'
                  ? { mobileNumber: target, code }
                  : current.intent === 'email'
                    ? { email: target, code }
                    : { code };
        const requestStage =
          current.action === 'remove'
            ? 'remove'
            : current.intent === 'mobile' || current.intent === 'email'
              ? stage === 'confirm'
                ? 'confirm'
                : 'prepare'
              : current.intent === 'authenticator'
                ? stage === 'confirm'
                  ? 'confirm'
                  : 'prepare'
                : undefined;
        const result = await securityRequest<Setup & { saved?: boolean }>(
          '',
          'PATCH',
          {
            intent: current.intent,
            proof,
            stage: requestStage,
            values,
          },
        );
        if (!result.saved) {
          setSetup(result);
          setCode('');
          setStage('confirm');
          if (result.target) {
            setClock(Date.now());
            setResendAt(Date.now() + 60000);
          }
          return;
        }
      }
      await saved('Security settings updated');
    });
  }
  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    await run('profile', async () => {
      const form = new FormData();
      for (const [name, value] of Object.entries({
        firstName,
        lastName,
        username,
        email: user.email,
        profileImageUrl: photo,
      }))
        form.set(name, value);
      const result = await saveProfileAction(undefined, form);
      if (result !== 'SAVED') throw new Error(result);
      await saved('Profile updated');
    });
  }
  async function selectPhoto(file?: File) {
    if (!file) return;
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      file.size > 512 * 1024
    ) {
      setError('Choose a PNG, JPEG or WebP image smaller than 512 KB.');
      return;
    }
    await run('photo', async () => {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read this photo.'));
        reader.readAsDataURL(file);
      });
      setPhoto(url);
    });
  }
  const disabled = isLoading || !data || Boolean(loadError);
  const verifyingIdentity =
    modal === 'security' &&
    stage === 'verify' &&
    Boolean(data?.verificationRequired);
  const verificationDescription =
    method === 'passkey'
      ? 'Use your passkey to verify it’s you.'
      : method === 'authenticator'
        ? appText.auth.enterAuthenticatorCode
        : method === 'sms'
          ? appText.auth.enterSmsCode
          : appText.auth.enterEmailCode;
  return (
    <main className="profile-settings mx-auto w-full max-w-4xl px-1 pb-12 pt-8 text-foreground sm:pt-12">
      <header className="flex flex-wrap items-center gap-4 pb-8 sm:gap-5">
        <UserAvatar
          name={user.name}
          email={user.email}
          profileImageUrl={user.profileImageUrl}
          sizeClass="size-14 sm:size-16"
          showInitialsFallback
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-xs text-muted-foreground">Your profile</p>
          <h1 className="truncate text-2xl font-medium tracking-tight">
            {user.name}
          </h1>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
        <Button
          variant="outline"
          onClick={openProfile}
          aria-label="Edit profile"
        >
          <Pencil data-icon="inline-start" />
          <span className="hidden sm:inline">Edit profile</span>
        </Button>
      </header>
      <Tabs defaultValue="account" className="gap-0">
        <TabsList
          variant="animated"
          aria-label="Profile sections"
          className="w-full sm:w-fit"
          activateOnFocus
        >
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="connections">Connections</TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
        </TabsList>
        {(loadError || googleLinkUnmatched) && (
          <Alert className="mt-6">
            <AlertDescription>
              {loadError
                ? 'Could not load your security settings. Please try again.'
                : 'Choose a Google account with the same verified email as your profile.'}
            </AlertDescription>
            {loadError && (
              <Button size="sm" variant="outline" onClick={() => void mutate()}>
                Try again
              </Button>
            )}
          </Alert>
        )}
        {accountLinked && (
          <p role="status" className="pt-5 text-sm text-muted-foreground">
            Your dashboard account is linked.
          </p>
        )}
        <TabsContent
          value="account"
          className="motion-safe:animate-fade-in-fast"
        >
          <SettingsSection
            id="account"
            title="Personal information"
            description="Your name and sign-in details."
          >
            <SettingRow
              icon={<UserRound className="size-4" />}
              title="Name"
              description={user.name}
            >
              <Button variant="ghost" size="sm" onClick={openProfile}>
                Edit
              </Button>
            </SettingRow>
            <Separator />
            <SettingRow
              icon={<UserRound className="size-4" />}
              title="Username"
              description={
                user.username
                  ? '@' + user.username
                  : 'Add a username to your account.'
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => openSecurity({ intent: 'username' })}
              >
                Change
              </Button>
            </SettingRow>
            <Separator />
            <SettingRow
              icon={<Mail className="size-4" />}
              title="Email address"
              description={
                <>
                  <span className="break-all">{user.email}</span>
                  <span className="mt-1 block text-xs">
                    {user.googleLinked
                      ? 'Linked to Google'
                      : user.emailVerified
                        ? 'Verified email'
                        : 'Not verified'}
                  </span>
                </>
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled || !data?.emailAvailable}
                onClick={() => openSecurity({ intent: 'email' })}
              >
                Change
              </Button>
            </SettingRow>
          </SettingsSection>
        </TabsContent>
        <TabsContent
          value="security"
          className="motion-safe:animate-fade-in-fast"
        >
          <SettingsSection
            id="security"
            title="Account security"
            description="Manage how you sign in and verify account changes."
          >
            <SettingRow
              icon={<ShieldCheck className="size-4" />}
              title="Two-factor authentication"
              description={
                user.twoFactorEnabled
                  ? 'Extra verification is turned on.'
                  : 'Add an extra check to protect your account.'
              }
            >
              <Switch
                aria-label="Two-factor authentication"
                checked={user.twoFactorEnabled}
                disabled={
                  disabled || (!user.twoFactorEnabled && !methods.length)
                }
                onCheckedChange={(enabled) =>
                  openSecurity({ intent: 'two-factor', enabled })
                }
              />
            </SettingRow>
            <Separator />
            <SettingRow
              icon={<KeyRound className="size-4" />}
              title="Password"
              description={
                user.hasPassword
                  ? 'Change the password you use to sign in.'
                  : 'Set a password for email sign-in.'
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => openSecurity({ intent: 'password' })}
              >
                {user.hasPassword ? 'Change' : 'Create'}
              </Button>
            </SettingRow>
            <Separator />
            <WebSessionPreferences />
            <Separator />
            <SettingRow
              icon={<Fingerprint className="size-4" />}
              title="Passkeys"
              description={
                data
                  ? `${data.passkeys.length} of 3 passkeys added. Sign in with your device.`
                  : 'Loading passkeys...'
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={openKeys}
              >
                Manage
              </Button>
            </SettingRow>
            <Separator />
            <SettingRow
              icon={<ShieldCheck className="size-4" />}
              title="Authenticator app"
              description={
                user.totpEnabled
                  ? 'Use codes from your authenticator app.'
                  : 'Set up verification codes that work offline.'
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() =>
                  openSecurity({ intent: 'authenticator', action: 'add' })
                }
              >
                {user.totpEnabled ? 'Replace' : 'Set up'}
              </Button>
              {user.totpEnabled && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove authenticator"
                  onClick={() =>
                    openSecurity({ intent: 'authenticator', action: 'remove' })
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </SettingRow>
            <Separator />
            <SettingRow
              icon={<Smartphone className="size-4" />}
              title="Mobile number"
              description={
                user.mobileVerified
                  ? user.mobileNumber
                  : data?.smsAvailable
                    ? 'Receive verification codes by text message.'
                    : 'SMS verification is unavailable.'
              }
            >
              <Button
                variant="outline"
                size="sm"
                disabled={disabled || !data?.smsAvailable}
                onClick={() =>
                  openSecurity({ intent: 'mobile', action: 'add' })
                }
              >
                {user.mobileVerified ? 'Change' : 'Set up'}
              </Button>
              {user.mobileVerified && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove mobile number"
                  onClick={() =>
                    openSecurity({ intent: 'mobile', action: 'remove' })
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </SettingRow>
          </SettingsSection>
        </TabsContent>
        <TabsContent
          value="connections"
          className="motion-safe:animate-fade-in-fast"
        >
          <SettingsSection
            id="connections"
            title="Connected accounts"
            description="Link a sign-in method or open your panels."
          >
            {(user.googleLinked || googleSignInEnabled) && (
              <>
                <SettingRow
                  icon={<Link2 className="size-4" />}
                  title="Google"
                  description={
                    user.googleLinked
                      ? 'Google sign-in is connected.'
                      : 'Connect a Google account with the same email.'
                  }
                >
                  {user.googleLinked ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => openSecurity({ intent: 'google' })}
                    >
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled || !user.emailVerified}
                      onClick={() =>
                        openSecurity({ intent: 'google', action: 'add' })
                      }
                    >
                      Connect
                    </Button>
                  )}
                </SettingRow>
                {connectedPanels && <Separator />}
              </>
            )}
            {connectedPanels ? (
              <SettingRow
                icon={<Link2 className="size-4" />}
                title="Linked panels"
                description="Switch between panels linked to your account."
              >
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href="/panels" />}
                >
                  View panels
                  <ArrowUpRight data-icon="inline-end" />
                </Button>
              </SettingRow>
            ) : (
              !user.googleLinked &&
              !googleSignInEnabled && (
                <p className="py-5 text-sm text-muted-foreground">
                  No sign-in services are connected yet.
                </p>
              )
            )}
          </SettingsSection>
        </TabsContent>
        <TabsContent
          value="preferences"
          className="motion-safe:animate-fade-in-fast"
        >
          <SettingsSection
            id="preferences"
            title="Playback preferences"
            description="Choose how video previews play while you browse."
          >
            <div className="flex flex-col gap-4 py-4">
              <div>
                <h3 className="text-sm font-medium">Video previews</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {videoPreviewMode === 'off'
                    ? 'Previews stay paused until you open a video.'
                    : videoPreviewMode === 'smart'
                      ? 'Previews adapt to how you browse.'
                      : 'Play previews for all visible videos.'}
                </p>
              </div>
              <ToggleGroup
                aria-label="Video previews"
                variant="contrast"
                multiple={false}
                value={[videoPreviewMode]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === 'off' || next === 'smart' || next === 'all')
                    setVideoPreviewMode?.(next);
                }}
              >
                <ToggleGroupItem value="off">Off</ToggleGroupItem>
                <ToggleGroupItem value="smart">Smart</ToggleGroupItem>
                <ToggleGroupItem value="all">All visible</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </SettingsSection>
        </TabsContent>
      </Tabs>
      <Dialog
        open={Boolean(modal)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent
          className={cn(
            'profile-dialog max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md',
            verifyingIdentity && 'p-6 sm:p-8',
          )}
          finalFocus={opener}
          showCloseButton={!busy}
        >
          <DialogHeader className={cn(verifyingIdentity && 'sr-only')}>
            <DialogTitle>
              {verifyingIdentity
                ? appText.auth.verifyTitle
                : stage === 'google-password'
                  ? 'Create a password'
                  : modal === 'profile'
                    ? 'Edit profile'
                    : modal === 'keys'
                      ? 'Your passkeys'
                      : change?.intent === 'password' && proof
                        ? 'Set a new password'
                        : titles[change?.intent ?? 'password']}
            </DialogTitle>
            <DialogDescription>
              {verifyingIdentity
                ? verificationDescription
                : stage === 'google-password'
                  ? 'Create a password so you can sign in after disconnecting Google.'
                  : modal === 'profile'
                    ? 'Keep your name and profile photo up to date.'
                    : modal === 'keys'
                      ? 'Use a fingerprint, face, screen lock or security key to sign in.'
                      : stage === 'verify'
                        ? data?.verificationRequired
                          ? 'First, verify it is you to continue.'
                          : 'Opening your account settings...'
                        : stage === 'confirm'
                          ? setup?.target
                            ? `Enter the code sent to ${setup.target}.`
                            : 'Scan the QR code, then enter a code from your authenticator.'
                          : factorVerified
                            ? 'Your identity is verified. Complete your change below.'
                            : 'Complete your change below.'}
            </DialogDescription>
          </DialogHeader>
          {error && !verifyingIdentity && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
              {restart && modal === 'security' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(busy)}
                  onClick={() => openSecurity(activeChange.current!)}
                >
                  Start again
                </Button>
              )}
            </Alert>
          )}
          {modal === 'profile' && (
            <form onSubmit={saveProfile} className="flex flex-col gap-5">
              <FieldGroup>
                <Field orientation="horizontal">
                  <UserAvatar
                    name={user.name}
                    email={user.email}
                    profileImageUrl={photo || undefined}
                    sizeClass="size-12"
                    showInitialsFallback
                  />
                  {user.googleLinked ? (
                    <FieldDescription>
                      Your photo is managed by Google.
                    </FieldDescription>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() => fileRef.current?.click()}
                      >
                        Change photo
                      </Button>
                      {photo && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setPhoto('')}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) =>
                      void selectPhoto(event.target.files?.[0])
                    }
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="profile-first-name">
                      First name
                    </FieldLabel>
                    <Input
                      id="profile-first-name"
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(event) => setFirstName(event.target.value)}
                      required
                      disabled={Boolean(busy)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="profile-last-name">
                      Last name
                    </FieldLabel>
                    <Input
                      id="profile-last-name"
                      autoComplete="family-name"
                      value={lastName}
                      onChange={(event) => setLastName(event.target.value)}
                      required
                      disabled={Boolean(busy)}
                    />
                  </Field>
                </div>
              </FieldGroup>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(busy)}
                  onClick={close}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={Boolean(busy)}>
                  {busy === 'profile' && (
                    <Loader2
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  )}
                  Save changes
                </Button>
              </DialogFooter>
            </form>
          )}
          {modal === 'keys' && (
            <div className="flex flex-col gap-5">
              <FieldDescription>
                {data?.passkeys.length ?? 0} of 3 passkeys added.
              </FieldDescription>
              {data?.passkeys.length ? (
                <ul className="flex flex-col gap-4" aria-label="Your passkeys">
                  {data.passkeys.map((key) => (
                    <li
                      key={key.id}
                      className="flex min-w-0 flex-wrap items-center gap-2"
                    >
                      <Fingerprint className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {key.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {key.lastUsedAt
                            ? `Last used ${new Date(key.lastUsedAt).toLocaleDateString()}`
                            : 'Not used yet'}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Rename ${key.name}`}
                        onClick={() =>
                          openSecurity({
                            intent: 'passkeys',
                            action: 'rename',
                            key,
                          })
                        }
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${key.name}`}
                        onClick={() =>
                          openSecurity({
                            intent: 'passkeys',
                            action: 'remove',
                            key,
                          })
                        }
                      >
                        <Trash2 />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Add your first passkey for a simpler sign-in.
                </p>
              )}
              {!supported && (
                <FieldDescription>
                  This browser cannot add or use passkeys. Open this panel on a
                  supported device.
                </FieldDescription>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={close}>
                  Done
                </Button>
                <Button
                  disabled={!supported || (data?.passkeys.length ?? 0) >= 3}
                  onClick={() =>
                    openSecurity({ intent: 'passkeys', action: 'add' })
                  }
                >
                  <Fingerprint data-icon="inline-start" />
                  Add passkey
                </Button>
              </DialogFooter>
            </div>
          )}
          {modal === 'security' &&
            stage === 'verify' &&
            (verifyingIdentity ? (
              <AuthEntryLayout
                className="mx-auto"
                title={appText.auth.verifyTitle}
                description={verificationDescription}
              >
                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                    {restart && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(busy)}
                        onClick={() => openSecurity(activeChange.current!)}
                      >
                        Start again
                      </Button>
                    )}
                  </Alert>
                )}
                <AuthVerificationMethodPicker
                  method={method}
                  availableMethods={methods.filter(
                    (option) => option !== 'passkey',
                  )}
                  onChange={(option) => void selectMethod(option)}
                  onPasskey={
                    methods.includes('passkey')
                      ? () => void selectMethod('passkey')
                      : undefined
                  }
                  disabled={Boolean(busy)}
                >
                  {(busy === 'verification' || busy === 'authorization') && (
                    <p
                      role="status"
                      className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"
                    >
                      <Loader2 className="size-4 animate-spin" />
                      {busy === 'authorization'
                        ? 'Preparing account settings...'
                        : method === 'passkey'
                          ? 'Use your passkey to verify.'
                          : 'Preparing verification...'}
                    </p>
                  )}
                  {challenge &&
                    method !== 'passkey' &&
                    busy !== 'verification' && (
                      <form onSubmit={verify}>
                        <FieldGroup>
                          <AuthCodeField
                            id="profile-verification-code"
                            label={
                              method === 'authenticator'
                                ? 'Authenticator code'
                                : 'Verification code'
                            }
                            description={
                              method === 'email'
                                ? `Sent to ${user.email}`
                                : method === 'sms'
                                  ? `Sent to ${user.mobileNumber}`
                                  : undefined
                            }
                            value={code}
                            onChange={setCode}
                            inputRef={codeRef}
                            disabled={Boolean(busy)}
                          />
                          <Button
                            type="submit"
                            disabled={Boolean(busy) || code.length !== 6}
                            aria-busy={busy === 'verify-code' || undefined}
                          >
                            {busy === 'verify-code' && (
                              <Loader2
                                data-icon="inline-start"
                                className="animate-spin"
                              />
                            )}
                            Verify and continue
                          </Button>
                          {(method === 'email' || method === 'sms') && (
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={Boolean(busy) || clock < resendAt}
                              onClick={() =>
                                void selectMethod(method, undefined, true)
                              }
                            >
                              {busy === 'verification-resend' ? (
                                <Loader2
                                  data-icon="inline-start"
                                  className="animate-spin"
                                />
                              ) : (
                                <RotateCw data-icon="inline-start" />
                              )}
                              {appText.auth.resendCode}
                            </Button>
                          )}
                        </FieldGroup>
                      </form>
                    )}
                  {(!challenge || method === 'passkey') &&
                    !busy &&
                    methods.length > 0 && (
                      <Button
                        onClick={() =>
                          void selectMethod(
                            methods.includes(method) ? method : methods[0],
                          )
                        }
                      >
                        Try {methodInfo[method].label.toLowerCase()} again
                      </Button>
                    )}
                </AuthVerificationMethodPicker>
                <Button
                  type="button"
                  variant="link"
                  className="auth-method-link mx-auto"
                  disabled={Boolean(busy)}
                  onClick={close}
                >
                  Cancel
                </Button>
              </AuthEntryLayout>
            ) : (
              <p
                role="status"
                className="py-4 text-center text-sm text-muted-foreground"
              >
                Preparing account settings...
              </p>
            ))}
          {modal === 'security' && stage !== 'verify' && (
            <form onSubmit={submitChange} className="flex flex-col gap-5">
              <FieldGroup>
                {factorVerified && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Check className="size-3.5" />
                    Identity verified
                  </p>
                )}
                {change?.intent === 'username' && (
                  <Field>
                    <FieldLabel htmlFor="profile-new-username">
                      New username
                    </FieldLabel>
                    <Input
                      id="profile-new-username"
                      value={target}
                      onChange={(event) => setTarget(event.target.value)}
                      autoComplete="username"
                      maxLength={80}
                      disabled={Boolean(busy)}
                    />
                    <FieldDescription>
                      Leave blank to use your email for sign-in.
                    </FieldDescription>
                  </Field>
                )}
                {change?.intent === 'google' && change.action === 'add' && (
                  <p className="text-sm leading-relaxed">
                    Continue with a Google account that uses {user.email}.
                  </p>
                )}
                {stage === 'google-consent' && (
                  <p className="text-sm leading-relaxed">
                    Changing your email will disconnect Google from this
                    account.{' '}
                    {user.hasPassword
                      ? 'Your current password will keep working.'
                      : 'First, create a password so you can still sign in.'}{' '}
                    You can reconnect a Google account that uses your new email
                    later.
                  </p>
                )}
                {(change?.intent === 'password' ||
                  stage === 'google-password') && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="profile-new-password">
                        New password
                      </FieldLabel>
                      <Input
                        id="profile-new-password"
                        type="password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                        minLength={8}
                        disabled={Boolean(busy)}
                      />
                      <FieldDescription>
                        At least 8 characters, uppercase, lowercase and a
                        number.
                      </FieldDescription>
                    </Field>
                    <Field
                      data-invalid={Boolean(
                        confirmation && password !== confirmation,
                      )}
                    >
                      <FieldLabel htmlFor="profile-confirm-password">
                        Confirm new password
                      </FieldLabel>
                      <Input
                        id="profile-confirm-password"
                        type="password"
                        autoComplete="new-password"
                        value={confirmation}
                        onChange={(event) =>
                          setConfirmation(event.target.value)
                        }
                        aria-invalid={Boolean(
                          confirmation && password !== confirmation,
                        )}
                        required
                        disabled={Boolean(busy)}
                      />
                      {confirmation && password !== confirmation && (
                        <FieldError>Passwords do not match.</FieldError>
                      )}
                    </Field>
                  </>
                )}
                {change?.intent === 'two-factor' && (
                  <p className="text-sm leading-relaxed">
                    {change.enabled
                      ? 'Turn on two-factor authentication for supported sign-ins. Your configured passkey or verification methods will be available.'
                      : 'Turn off the additional two-factor requirement. Your configured verification methods will stay connected.'}
                  </p>
                )}
                {(change?.intent === 'mobile' || change?.intent === 'email') &&
                  change.action !== 'remove' &&
                  stage === 'edit' && (
                    <Field>
                      <FieldLabel htmlFor="profile-new-contact">
                        {change.intent === 'mobile'
                          ? 'Mobile number'
                          : 'New email address'}
                      </FieldLabel>
                      <Input
                        id="profile-new-contact"
                        type={change.intent === 'email' ? 'email' : 'tel'}
                        autoComplete={
                          change.intent === 'email' ? 'email' : 'tel'
                        }
                        placeholder={
                          change.intent === 'mobile'
                            ? '+94 7XXXXXXXX'
                            : 'you@example.com'
                        }
                        value={target}
                        onChange={(event) => setTarget(event.target.value)}
                        required
                        disabled={Boolean(busy)}
                      />
                      <FieldDescription>
                        We will send a code to confirm this{' '}
                        {change.intent === 'mobile' ? 'number' : 'address'}.
                      </FieldDescription>
                    </Field>
                  )}
                {change?.intent === 'authenticator' &&
                  change.action !== 'remove' &&
                  stage === 'confirm' && (
                    <>
                      <div className="flex justify-center">
                        {qr ? (
                          <img
                            src={qr}
                            alt="Scan this QR code with your authenticator app"
                            width={184}
                            height={184}
                            className="rounded-lg"
                          />
                        ) : (
                          <Loader2 className="size-5 animate-spin" />
                        )}
                      </div>
                      <details className="text-sm">
                        <summary className="cursor-pointer text-muted-foreground">
                          Cannot scan? Use a setup key
                        </summary>
                        <code className="mt-2 block break-all rounded-md bg-muted p-3 text-xs">
                          {setup?.secret}
                        </code>
                      </details>
                    </>
                  )}
                {stage === 'confirm' && (
                  <AuthCodeField
                    id="profile-setup-code"
                    label={
                      change?.intent === 'authenticator'
                        ? 'Authenticator code'
                        : 'Verification code'
                    }
                    value={code}
                    onChange={setCode}
                    inputRef={codeRef}
                    disabled={Boolean(busy)}
                  />
                )}
                {change?.intent === 'passkeys' &&
                  change.action !== 'remove' && (
                    <Field>
                      <FieldLabel htmlFor="profile-passkey-name">
                        Passkey name
                      </FieldLabel>
                      <Input
                        id="profile-passkey-name"
                        value={keyName}
                        onChange={(event) => setKeyName(event.target.value)}
                        maxLength={64}
                        placeholder="e.g. My phone"
                        required
                        disabled={Boolean(busy)}
                      />
                    </Field>
                  )}
                {(change?.action === 'remove' ||
                  (change?.intent === 'google' && change.action !== 'add')) && (
                  <p className="text-sm leading-relaxed">
                    {change.intent === 'passkeys'
                      ? `Remove ${change.key?.name}? This passkey will no longer sign in to this panel.`
                      : change.intent === 'google'
                        ? 'Disconnect Google from this account? Your other sign-in methods will stay available.'
                        : change.intent === 'mobile'
                          ? 'Remove this mobile number from your verification methods?'
                          : 'Remove your authenticator app? Codes from it will no longer be accepted.'}
                  </p>
                )}
              </FieldGroup>
              <DialogFooter>
                {stage === 'confirm' && setup?.target && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={Boolean(busy) || clock < resendAt}
                    onClick={() =>
                      void run('resend', async () => {
                        const current = activeChange.current!;
                        const next = await securityRequest<Setup>('', 'PATCH', {
                          intent: current.intent,
                          proof,
                          stage: 'prepare',
                          values:
                            current.intent === 'email'
                              ? { email: target }
                              : { mobileNumber: target },
                        });
                        setSetup(next);
                        setCode('');
                        setClock(Date.now());
                        setResendAt(Date.now() + 60000);
                      })
                    }
                  >
                    {busy === 'resend' && (
                      <Loader2
                        data-icon="inline-start"
                        className="animate-spin"
                      />
                    )}
                    Resend code
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={Boolean(busy)}
                  onClick={close}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    Boolean(busy) || (stage === 'confirm' && code.length !== 6)
                  }
                >
                  {busy === 'save' && (
                    <Loader2
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  )}
                  {stage === 'google-consent'
                    ? user.hasPassword
                      ? 'Disconnect Google'
                      : 'Continue'
                    : stage === 'google-password'
                      ? 'Create password & disconnect'
                      : change?.action === 'remove'
                        ? 'Remove'
                        : change?.intent === 'google'
                          ? change.action === 'add'
                            ? 'Continue with Google'
                            : 'Disconnect Google'
                          : change?.intent === 'two-factor'
                            ? change.enabled
                              ? 'Enable 2FA'
                              : 'Disable 2FA'
                            : change?.intent === 'passkeys' &&
                                change.action === 'add'
                              ? 'Add passkey'
                              : stage === 'confirm'
                                ? 'Verify & save'
                                : change?.intent === 'email' ||
                                    change?.intent === 'mobile'
                                  ? 'Continue'
                                  : 'Save changes'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
