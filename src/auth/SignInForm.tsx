'use client';

import VerificationSignOut from './VerificationSignOut';
import { META_TITLE } from '@/app/config';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import Container from '@/components/Container';
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
} from 'react';
import { preconnect } from 'react-dom';
import {
  signInAction,
  signInWithGoogleAction,
} from './actions';
import { useSWRConfig } from 'swr';
import { SWR_KEYS } from '@/swr';
import ErrorNote from '@/components/ErrorNote';
import {
  KEY_CALLBACK_URL,
  KEY_2FA_CODE_SENT,
  KEY_CREDENTIALS_SIGN_IN_ERROR,
  KEY_CREDENTIALS_SUCCESS,
  parseTwoFactorResponse,
  type TwoFactorMethod,
} from '.';
import { useSearchParams } from 'next/navigation';
import { getAuthCallbackPath } from './redirects';
import { useAppState } from '@/app/AppState';
import { clsx } from 'clsx/lite';
import { PATH_ROOT } from '@/app/path';
import AuthEntryLayout from './AuthEntryLayout';
import AuthCodeField from './AuthCodeField';
import AuthVerificationMethodPicker, { type VerificationMethod } from './AuthVerificationMethodPicker';
import { useAppText } from '@/i18n/state/client';
import LinkWithStatus from '@/components/LinkWithStatus';
import { RotateCw } from 'lucide-react';
import { FcGoogle } from 'react-icons/fc';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import AuthSubmitButton from './AuthSubmitButton';
import PasskeySignInButton, { PasskeyVerification, PasskeyVerificationStatus, type PasskeyVerificationHandle } from './PasskeySignInButton';

const prepareGoogleSignInConnection = () => preconnect('https://accounts.google.com');

export default function SignInForm({
  includeTitle = true,
  shouldRedirect = true,
  googleSignInEnabled = false,
  newRegistrationsEnabled = true,
  className,
}: {
  includeTitle?: boolean
  shouldRedirect?: boolean
  googleSignInEnabled?: boolean
  newRegistrationsEnabled?: boolean
  className?: string
}) {
  const params = useSearchParams();
  const callbackPath = getAuthCallbackPath(params.get(KEY_CALLBACK_URL)) ?? PATH_ROOT;

  const { setUserEmail } = useAppState();
  const { mutate } = useSWRConfig();

  const appText = useAppText();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordStep, setPasswordStep] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const passkeyRef = useRef<PasskeyVerificationHandle>(null);
  const automaticPasskey = useRef(false);
  const attemptedAutomaticPasskey = useRef(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] =
    useState<ReturnType<typeof parseTwoFactorResponse>>();
  const [selectedTwoFactorMethod, setSelectedTwoFactorMethod] =
    useState<VerificationMethod>();
  const [response, action, isActionPending] = useActionState(signInAction, undefined);

  const emailRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const twoFactorCodeRef = useRef<HTMLInputElement>(null);
  const resendRequestedRef = useRef(false);
  useEffect(() => {
    const timeout = setTimeout(() => emailRef.current?.focus(), 100);
    return () => clearTimeout(timeout);
  }, []);
  useEffect(() => {
    if (passwordStep) passwordRef.current?.focus();
  }, [passwordStep]);

  useEffect(() => {
    if (response === KEY_CREDENTIALS_SUCCESS) {
      setUserEmail?.(email);
    }
  }, [setUserEmail, response, email]);

  useEffect(() => {
    // The app refreshes session state after a sign-in redirect. The embedded
    // upload form stays on its current route and must refresh it here.
    if (!shouldRedirect && response === KEY_CREDENTIALS_SUCCESS) {
      void mutate(SWR_KEYS.GET_AUTH).catch(() => undefined);
    }
  }, [mutate, response, shouldRedirect]);

  const latestTwoFactorChallenge = useMemo(
    () => parseTwoFactorResponse(response),
    [response],
  );
  const twoFactorState = latestTwoFactorChallenge ?? twoFactorChallenge;
  const twoFactorMethods = twoFactorState?.available ?? [];
  const hasVerificationPasskeys = Boolean(twoFactorState?.hasPasskeys || twoFactorChallenge?.hasPasskeys);
  const twoFactorMethod: VerificationMethod = selectedTwoFactorMethod === 'passkey' && hasVerificationPasskeys ? 'passkey'
    : selectedTwoFactorMethod && selectedTwoFactorMethod !== 'passkey' && twoFactorMethods.includes(selectedTwoFactorMethod)
    ? selectedTwoFactorMethod
    : hasVerificationPasskeys ? 'passkey' : twoFactorState?.preferred ?? 'email';

  useEffect(() => {
    if (latestTwoFactorChallenge) {
      // Preserve the verification screen when a submitted code is invalid.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTwoFactorChallenge(previous => ({ ...latestTwoFactorChallenge,
        hasPasskeys: latestTwoFactorChallenge.hasPasskeys ?? previous?.hasPasskeys,
      }));
    }
  }, [latestTwoFactorChallenge]);

  useEffect(() => {
    if (isActionPending || !resendRequestedRef.current) { return; }
    if (latestTwoFactorChallenge?.state === KEY_2FA_CODE_SENT) {
      // Clear an old code only after the replacement was actually sent.
      // A throttled or failed resend leaves the user's current code intact.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTwoFactorCode('');
    }
    resendRequestedRef.current = false;
  }, [isActionPending, latestTwoFactorChallenge]);

  const isFormValid =
    email.length > 0 && password.length > 0 &&
    (!twoFactorState || twoFactorCode.length === 6);
  const needsTwoFactor = Boolean(twoFactorState);
  const codeSent = twoFactorState?.state === KEY_2FA_CODE_SENT &&
    twoFactorState.preferred === twoFactorMethod;
  const showCode = needsTwoFactor && twoFactorMethod !== 'passkey';
  useEffect(() => {
    if (isActionPending || !twoFactorState?.hasPasskeys || attemptedAutomaticPasskey.current || !passkeyRef.current) return;
    attemptedAutomaticPasskey.current = true;automaticPasskey.current = true;
    void passkeyRef.current.start();
  }, [isActionPending, twoFactorState?.hasPasskeys]);
  function selectVerificationMethod(method: TwoFactorMethod) {
    if (isActionPending || passkeyBusy) return;
    setSelectedTwoFactorMethod(method);
    setTwoFactorCode('');
    resendRequestedRef.current = false;
    if (method !== 'authenticator' && formRef.current) {
      const data = new FormData(formRef.current);
      data.set('twoFactorMethod', method);
      data.delete('twoFactorCode');
      data.set('intent', 'resend-2fa');
      startTransition(() => action(data));
    }
  }
  const verificationInstruction = twoFactorMethod === 'passkey'
    ? 'Use your passkey to verify it’s you.'
    : twoFactorMethod === 'sms'
    ? appText.auth.enterSmsCode
    : twoFactorMethod === 'email'
      ? appText.auth.enterEmailCode
      : appText.auth.enterAuthenticatorCode;
  const codeSentMessage = twoFactorMethod === 'sms'
    ? appText.auth.newSmsCodeSent
    : appText.auth.newEmailCodeSent;
  const signInError = latestTwoFactorChallenge?.error ?? (
    typeof response === 'string' && response !== KEY_CREDENTIALS_SUCCESS &&
    !latestTwoFactorChallenge
      ? response === KEY_CREDENTIALS_SIGN_IN_ERROR
        ? needsTwoFactor
          ? appText.auth.invalidVerificationCode
          : appText.auth.invalidEmailPassword
        : response
      : undefined
  );

  useEffect(() => {
    if (needsTwoFactor && showCode && !passkeyBusy && !automaticPasskey.current) {
      const timeout = setTimeout(
        () => twoFactorCodeRef.current?.focus(),
        100,
      );
      return () => clearTimeout(timeout);
    }
  }, [needsTwoFactor, showCode, twoFactorMethod, passkeyBusy]);

  const startPasskeyVerification = () => { setSelectedTwoFactorMethod('passkey');void passkeyRef.current?.start(); };
  const verificationPasskey = needsTwoFactor && hasVerificationPasskeys ? <PasskeyVerification
    ref={passkeyRef} disabled={isActionPending} onBusyChange={setPasskeyBusy} expectedIdentifier={email.trim()} shouldRedirect={shouldRedirect}
    onFailure={() => {
      const wasAutomatic = automaticPasskey.current;
      automaticPasskey.current = false;
      const fallback = twoFactorMethods.includes('authenticator') ? 'authenticator' : 'email';
      setSelectedTwoFactorMethod(fallback);setTwoFactorCode('');
      if (fallback === 'email' && formRef.current) {
        const data = new FormData(formRef.current);data.set('twoFactorMethod',fallback);data.delete('twoFactorCode');data.set('intent','resend-2fa');
        startTransition(() => action(data));
      }
      return wasAutomatic;
    }} /> : null;

  if (includeTitle) return <AuthEntryLayout className={className}
    title={needsTwoFactor ? appText.auth.verifyTitle : `Welcome to ${META_TITLE}`}
    description={needsTwoFactor ? verificationInstruction : undefined}
    action={!needsTwoFactor && (passwordStep
      ? <>Continue as{' '}<bdi className="break-all font-medium text-foreground">{email.trim()}</bdi></>
      : newRegistrationsEnabled ? <>Don’t have an account?{' '}
        <LinkWithStatus href="/sign-up" className="underline underline-offset-4">Sign up</LinkWithStatus>
      </> : undefined)}>
    <form ref={formRef} action={passwordStep || needsTwoFactor ? action : undefined}
      onSubmit={event => {
        if (!passwordStep && !needsTwoFactor) {
          event.preventDefault();
          if (email.trim()) setPasswordStep(true);
        }
      }}>
      <FieldGroup>
        {signInError && <ErrorNote>{signInError}</ErrorNote>}
        {shouldRedirect && <input type="hidden" name={KEY_CALLBACK_URL} value={callbackPath} />}
        {needsTwoFactor ? <>
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="password" value={password} />
          <AuthVerificationMethodPicker method={twoFactorMethod} availableMethods={twoFactorMethods}
            onPasskey={hasVerificationPasskeys ? startPasskeyVerification : undefined}
            disabled={isActionPending || passkeyBusy} onChange={selectVerificationMethod}>
            {twoFactorMethod === 'passkey' ? <PasskeyVerificationStatus busy={passkeyBusy} /> : <FieldGroup>
              {showCode && <AuthCodeField id="twoFactorCode" label={appText.auth.verificationCode}
                inputRef={twoFactorCodeRef} value={twoFactorCode} onChange={setTwoFactorCode} disabled={isActionPending || passkeyBusy} />}
              <AuthSubmitButton disabled={isActionPending || passkeyBusy || (showCode && !isFormValid)}>
                {showCode ? appText.auth.verifyCode : twoFactorMethod === 'sms' ? 'Send SMS code' : 'Send email code'}
              </AuthSubmitButton>
              {showCode && twoFactorMethod !== 'authenticator' && <AuthSubmitButton variant="ghost" name="intent" value="resend-2fa" disabled={isActionPending || passkeyBusy}
                onClick={() => { resendRequestedRef.current = true; }}>
                <RotateCw data-icon="inline-start" />{appText.auth.resendCode}
              </AuthSubmitButton>}
            </FieldGroup>}
          </AuthVerificationMethodPicker>
        </> : passwordStep ? <>
          <input type="hidden" name="email" value={email} />
          <Field>
            <FieldLabel htmlFor="password">{appText.auth.password}</FieldLabel>
            <Input ref={passwordRef} id="password" name="password" type="password" autoComplete="current-password"
              value={password} onChange={event => setPassword(event.target.value)} readOnly={isActionPending || passkeyBusy || googlePending} required />
            <FieldDescription className="text-right">
              <LinkWithStatus href="/password-reset" className="underline underline-offset-4">{appText.auth.forgotPassword}</LinkWithStatus>
            </FieldDescription>
          </Field>
          <AuthSubmitButton disabled={!isFormValid || passkeyBusy || googlePending}>{appText.auth.signIn}</AuthSubmitButton>
        </> : <>
          <Field>
            <FieldLabel htmlFor="email">{appText.auth.email}</FieldLabel>
            <Input ref={emailRef} id="email" name="email" type="text" autoComplete="username" autoCapitalize="none"
              placeholder="m@example.com" value={email} onChange={event => setEmail(event.target.value)} readOnly={passkeyBusy || googlePending} required />
          </Field>
          <Button type="submit" disabled={!email.trim() || passkeyBusy || googlePending}>Continue</Button>
        </>}
      </FieldGroup>
    </form>
    {!needsTwoFactor && <FieldSeparator>{appText.auth.or}</FieldSeparator>}
    {!needsTwoFactor && <FieldGroup data-auth-providers className="gap-2">
      {googleSignInEnabled && <form action={signInWithGoogleAction}>
        {shouldRedirect && <input type="hidden" name={KEY_CALLBACK_URL} value={callbackPath} />}
        <Field>
          <AuthSubmitButton variant="outline" disabled={passkeyBusy || isActionPending} onPendingChange={setGooglePending} onFocus={prepareGoogleSignInConnection} onPointerEnter={prepareGoogleSignInConnection}>
            <FcGoogle data-icon="inline-start" />{appText.auth.continueWithGoogle}
          </AuthSubmitButton>
        </Field>
      </form>}
      <PasskeySignInButton disabled={isActionPending || googlePending} onBusyChange={setPasskeyBusy}
        shouldRedirect={shouldRedirect} />
    </FieldGroup>}
    {verificationPasskey}
    {needsTwoFactor && <VerificationSignOut disabled={isActionPending || passkeyBusy} />}
  </AuthEntryLayout>;

  return (
    <Container
      color="gray-border"
      className={clsx(
        'w-full max-w-sm rounded-2xl bg-content px-6 py-7 shadow-lg sm:px-8',
        className,
      )}
    >
      <form ref={formRef} action={action} className="w-full">
        <div className="space-y-5 w-full">
          {signInError && <ErrorNote>{signInError}</ErrorNote>}
          {needsTwoFactor && showCode && !signInError &&
            <FieldDescription role="status">
              {codeSent
                ? codeSentMessage
                : appText.auth.enterCurrentCode}
            </FieldDescription>}
          <div className="space-y-4 w-full">
            {needsTwoFactor
              ? <>
                <input type="hidden" name="email" value={email} />
                <input type="hidden" name="password" value={password} />
              </>
              : <>
                <FieldsetWithStatus
                  id="email"
                  inputRef={emailRef}
                  label={appText.auth.email}
                  autoComplete="username"
                  value={email}
                  onChange={setEmail}
                />
                <div>
                  <FieldsetWithStatus
                    id="password"
                    label={appText.auth.password}
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={setPassword}
                  />
                </div>
              </>}
            {shouldRedirect &&
              <input
                type="hidden"
                name={KEY_CALLBACK_URL}
                value={callbackPath}
              />}
          </div>
          {needsTwoFactor
            ? <AuthVerificationMethodPicker
              method={twoFactorMethod}
              availableMethods={twoFactorMethods}
              onPasskey={hasVerificationPasskeys ? startPasskeyVerification : undefined}
              disabled={isActionPending || passkeyBusy}
              onChange={selectVerificationMethod}
            >
              {twoFactorMethod === 'passkey' ? <PasskeyVerificationStatus busy={passkeyBusy} /> : <div className="space-y-4">
                {showCode && <AuthCodeField
                  id="twoFactorCode"
                  label={appText.auth.verificationCode}
                  inputRef={twoFactorCodeRef}
                  value={twoFactorCode}
                  onChange={setTwoFactorCode}
                  disabled={isActionPending}
                />}
                <div className="grid w-full grid-cols-1 gap-2">
                  <AuthSubmitButton
                    disabled={isActionPending || (showCode && !isFormValid)}
                    className="w-full justify-center rounded-lg"
                  >
                    {showCode
                      ? appText.auth.verifyCode
                      : twoFactorMethod === 'sms' ? 'Send SMS code' : 'Send email code'}
                  </AuthSubmitButton>
                  {showCode && twoFactorMethod !== 'authenticator' &&
                    <AuthSubmitButton
                      variant="ghost"
                      disabled={isActionPending}
                      name="intent"
                      value="resend-2fa"
                      onClick={() => { resendRequestedRef.current = true; }}
                      className="w-full justify-center"
                    >
                      <RotateCw data-icon="inline-start" />{appText.auth.resendCode}
                    </AuthSubmitButton>}
                </div>
              </div>}
            </AuthVerificationMethodPicker>
            : <AuthSubmitButton
              disabled={!isFormValid}
              className="w-full justify-center rounded-lg"
            >
              {appText.auth.signIn}
            </AuthSubmitButton>}
        </div>
      </form>
      {verificationPasskey}
      {!needsTwoFactor && googleSignInEnabled && <>
        <div
          className="flex w-full items-center gap-3 text-xs uppercase text-dim"
        >
          <span className="h-px flex-1 bg-medium" />
          <span>{appText.auth.or}</span>
          <span className="h-px flex-1 bg-medium" />
        </div>
        <form action={signInWithGoogleAction} className="w-full">
          {shouldRedirect && <input
            type="hidden"
            name={KEY_CALLBACK_URL}
            value={callbackPath}
          />}
          <AuthSubmitButton variant="outline"
            onFocus={prepareGoogleSignInConnection}
            onPointerEnter={prepareGoogleSignInConnection}
            className="w-full justify-center"
          >
            <FcGoogle data-icon="inline-start" />{appText.auth.continueWithGoogle}
          </AuthSubmitButton>
        </form>
      </>}
      {!needsTwoFactor &&
        <div className={clsx(
          'flex w-full gap-3 text-sm',
          newRegistrationsEnabled ? 'justify-between' : 'justify-end',
        )}>
          {newRegistrationsEnabled &&
            <LinkWithStatus href="/sign-up" className="link">
              {appText.auth.createAccount}
            </LinkWithStatus>}
          <LinkWithStatus href="/password-reset" className="link">
            {appText.auth.forgotPassword}
          </LinkWithStatus>
        </div>}
      {needsTwoFactor && <VerificationSignOut disabled={isActionPending} />}
    </Container>
  );
}
