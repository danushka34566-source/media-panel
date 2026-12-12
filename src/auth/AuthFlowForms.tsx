'use client';

import Container from '@/components/Container';
import ErrorNote from '@/components/ErrorNote';
import Note from '@/components/Note';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import SubmitButtonWithStatus from '@/components/SubmitButtonWithStatus';
import LinkWithStatus from '@/components/LinkWithStatus';
import BackLink from '@/components/BackLink';
import { clsx } from 'clsx/lite';
import { FiArrowLeft, FiMail, FiKey } from 'react-icons/fi';
import { FcGoogle } from 'react-icons/fc';
import { useActionState, useEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react';
import { useAccountAvailability } from './useAccountAvailability';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from '@/components/ui/field';
import AuthSubmitButton from './AuthSubmitButton';
import AuthHeading from './AuthHeading';
import AuthEntryLayout from './AuthEntryLayout';
import AuthCodeField from './AuthCodeField';
import { SIGNUP_VERIFICATION_REQUESTED } from '.';
import {
  confirmPasswordResetAction,
  confirmProfileEmailChangeAction,
  checkRegistrationFieldAction,
  requestPasswordResetAction,
  resendProfileEmailChangeCodeAction,
  resendSignUpVerificationAction,
  signInWithGoogleAction,
  signUpAction,
  verifyEmailAction,
} from './actions';

function RegistrationField({ label, error, message, ...input }: ComponentProps<'input'> & {
  id: string;
  label: string;
  error?: string;
  message?: string;
}) {
  const description = `${input.id}-status`;
  return <Field data-invalid={Boolean(error) || undefined}>
    <FieldLabel htmlFor={input.id}>{label}</FieldLabel>
    <Input {...input}
      aria-invalid={error ? true : undefined} aria-describedby={error || message ? description : undefined} />
    {(error || message) && <FieldDescription id={description} role="status" aria-live="polite"
      className={clsx(error && 'text-destructive')}>{error || message}</FieldDescription>}
  </Field>;
}

export function SignUpForm({ googleSignInEnabled = false }: { googleSignInEnabled?: boolean }) {
  const [step, setStep] = useState(0);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [response, action, pending] = useActionState(signUpAction, undefined);
  const form = useRef<HTMLFormElement>(null);
  const emailStatus = useAccountAvailability(checkRegistrationFieldAction, 'email', email, step === 1);
  const usernameStatus = useAccountAvailability(checkRegistrationFieldAction, 'username', username, step === 2);
  const passwordsMatch = password === confirmPassword;
  const strongPassword = password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password);
  const ready = [Boolean(firstName.trim() && lastName.trim()), emailStatus.ready, usernameStatus.ready,
    strongPassword && passwordsMatch][step];

  useEffect(() => {
    if (step > 0) form.current?.querySelector<HTMLInputElement>('input:not([type="hidden"])')?.focus();
  }, [step]);

  function continueRegistration(event: FormEvent<HTMLFormElement>) {
    if (step === 3 && ready) return;
    event.preventDefault();
    if (ready) setStep(step + 1);
  }
  return (
    <AuthContainer
      title="Create your account"
      brand
      action={<>Already have an account?{' '}
        <LinkWithStatus href="/sign-in" className="font-medium text-main underline underline-offset-4">Sign in</LinkWithStatus>
      </>}
    >
      <form ref={form} action={step === 3 ? action : undefined} onSubmit={continueRegistration}
        method={step === 3 ? undefined : 'post'} className="w-full">
        <FieldGroup>
        {step > 0 && <Progress value={step * 25} aria-label="Signup progress" aria-valuetext={`${step} of 4 steps completed`} />}
        {step === 0 ? <FieldGroup>
          <RegistrationField id="registration-first-name" name="firstName" label="First name" autoComplete="given-name"
            value={firstName} onChange={event => setFirstName(event.target.value)} maxLength={255} required />
          <RegistrationField id="registration-last-name" name="lastName" label="Last name" autoComplete="family-name"
            value={lastName} onChange={event => setLastName(event.target.value)} maxLength={255} required />
        </FieldGroup> : <>
          <input type="hidden" name="firstName" value={firstName} />
          <input type="hidden" name="lastName" value={lastName} />
        </>}
        {step === 1 && <RegistrationField id="registration-email" name="email" label="Email" type="email"
          value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" maxLength={254}
          error={emailStatus.error} message={emailStatus.message} required />}
        {step > 1 && <input type="hidden" name="email" value={email} />}
        {step === 2 && <RegistrationField id="registration-username" name="username" label="Username" autoComplete="username"
          value={username} onChange={event => setUsername(event.target.value)} autoCapitalize="none" spellCheck={false}
          error={usernameStatus.error} message={usernameStatus.message} maxLength={30} required />}
        {step > 2 && <input type="hidden" name="username" value={username} />}
        {step === 3 && <>
          <RegistrationField id="registration-password" name="password" label="Password" type="password"
            value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password"
            message="Use at least 8 characters with uppercase, lowercase and a number." minLength={8} readOnly={pending} required />
          <RegistrationField id="registration-confirm-password" name="confirmPassword" label="Confirm password" type="password"
            value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password"
            error={confirmPassword && !passwordsMatch ? 'Passwords do not match' : undefined} readOnly={pending} required />
          {response && <ErrorNote>{response}</ErrorNote>}
        </>}
        <Field>
          {step === 3 ? <AuthSubmitButton disabled={!ready}>
            Create account
          </AuthSubmitButton> : <Button type="submit" disabled={!ready}>
            Continue
          </Button>}
          {step > 0 && <Button type="button" variant="outline" disabled={pending} onClick={() => setStep(step - 1)}>
            <FiArrowLeft aria-hidden="true" data-icon="inline-start" /> Back
          </Button>}
        </Field>
        </FieldGroup>
      </form>
      {googleSignInEnabled && <>
        <FieldSeparator>Or</FieldSeparator>
        <form action={signInWithGoogleAction} className="w-full">
          <Field>
          <AuthSubmitButton variant="outline">
            <FcGoogle aria-hidden="true" data-icon="inline-start" />
            Sign up with Google
          </AuthSubmitButton>
          </Field>
        </form>
      </>}
    </AuthContainer>
  );
}

export function VerifyEmailForm({
  initialEmail,
  initialDeliveryFailed,
  initialDeliverySucceeded,
  isEmailChange = false,
}: {
  initialEmail?: string
  initialDeliveryFailed?: boolean
  initialDeliverySucceeded?: boolean
  isEmailChange?: boolean
}) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [verificationError, setVerificationError] = useState<string>();
  const [delivery, setDelivery] = useState(initialDeliveryFailed
    ? {
      error: true,
      message: isEmailChange
        ? 'Could not send the verification email. Request another code below.'
        : 'Your account was created, but the verification email could not be sent. Request another code below.',
    }
    : initialDeliverySucceeded
      ? { error: false, message: 'Verification code sent. Check your email.' }
      : undefined);
  const [, verifyAction, isVerifying] = useActionState(
    async (_state: undefined, formData: FormData) => {
      const verify = isEmailChange ? confirmProfileEmailChangeAction : verifyEmailAction;
      setVerificationError(await verify(undefined, formData));
      return undefined;
    }, undefined);
  const [, resendAction, isResending] = useActionState(
    async (_state: undefined, formData: FormData) => {
      setDelivery(undefined);
      const resend = isEmailChange
        ? resendProfileEmailChangeCodeAction : resendSignUpVerificationAction;
      const response = await resend(undefined, formData);
      const isSent = response === 'SENT' || response === SIGNUP_VERIFICATION_REQUESTED;
      if (isSent) {
        setCode('');
        setVerificationError(undefined);
      }
      setDelivery({
        error: !isSent,
        message: response === 'SENT' ? 'Verification code sent. Check your email.' : response,
      });
      return undefined;
    }, undefined);
  return (
    <AuthContainer
      title={isEmailChange ? 'Verify your new email' : 'Email verification'}
      icon={<FiMail size={20} />}
      description="Enter the six-digit code sent to your inbox."
      action={<BackLink
        href={isEmailChange ? '/profile' : '/sign-in'}
        matchPath
        className="font-medium text-main underline underline-offset-4"
      >
        {isEmailChange ? 'Back to profile' : 'Back to sign in'}
      </BackLink>}
    >
      <form action={verifyAction} className="w-full space-y-5">
        {delivery && (delivery.error
          ? <ErrorNote>{delivery.message}</ErrorNote>
          : <Note role="status">{delivery.message}</Note>)}
        {verificationError && <ErrorNote>{verificationError}</ErrorNote>}
        <FieldsetWithStatus
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          readOnly={isEmailChange || isResending}
          onChange={value => {
            setEmail(value);
            setCode('');
            setVerificationError(undefined);
            setDelivery(undefined);
          }}
        />
        <AuthCodeField
          id="code"
          label="Verification code"
          value={code}
          onChange={value => {
            setCode(value);
            setVerificationError(undefined);
          }}
        />
        <SubmitButtonWithStatus
          disabled={!email || code.length < 6 || isResending}
          className="auth-flow-button w-full justify-center"
        >
          {isEmailChange ? 'Verify email' : 'Verify account'}
        </SubmitButtonWithStatus>
      </form>
      <form action={resendAction} className="w-full">
        <input type="hidden" name="email" value={email} />
        <SubmitButtonWithStatus
          disabled={!email || isVerifying}
          className="auth-flow-button w-full justify-center"
        >
          Resend verification code
        </SubmitButtonWithStatus>
      </form>
    </AuthContainer>
  );
}

export function PasswordResetForm({
  initialEmail,
  codeSent,
}: {
  initialEmail?: string
  codeSent?: boolean
}) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [requestResponse, requestAction] =
    useActionState(requestPasswordResetAction, undefined);
  const [confirmResponse, confirmAction] =
    useActionState(confirmPasswordResetAction, undefined);
  return (
    <AuthContainer
      title={codeSent ? 'Enter reset code' : 'Reset your password'}
      icon={<FiKey size={20} />}
      description={codeSent
        ? 'Enter the six-digit code from your email and choose a new password.'
        : 'We will email you a secure code to confirm this password change.'}
      action={<>Remember your password?{' '}
        <LinkWithStatus href="/sign-in" className="font-medium text-main underline underline-offset-4">Sign in</LinkWithStatus>
      </>}
    >
      {!codeSent
        ? <form action={requestAction} className="w-full space-y-5">
          {requestResponse && <ErrorNote>{requestResponse}</ErrorNote>}
          <FieldsetWithStatus label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
          <SubmitButtonWithStatus
            disabled={!email}
            className="auth-flow-button w-full justify-center"
          >
            Send reset code
          </SubmitButtonWithStatus>
        </form>
        : <form action={confirmAction} className="w-full space-y-5">
          {confirmResponse && <ErrorNote>{confirmResponse}</ErrorNote>}
          <FieldsetWithStatus label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
          <AuthCodeField
            id="code"
            label="Reset code"
            value={code}
            onChange={setCode}
          />
          <FieldsetWithStatus id="password" label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} />
          <SubmitButtonWithStatus
            disabled={!email || code.length < 6 || !password}
            className="auth-flow-button w-full justify-center"
          >
            Reset password
          </SubmitButtonWithStatus>
        </form>}
    </AuthContainer>
  );
}

function AuthContainer({
  title,
  description,
  icon,
  brand,
  action,
  children,
}: {
  title: string
  description?: string
  icon?: React.ReactNode
  brand?: boolean
  action?: React.ReactNode
  children: React.ReactNode
}) {
  if (brand) return <AuthEntryLayout title={title} description={description} action={action}>
    {children}
  </AuthEntryLayout>;
  return (
    <Container
      color="auth"
      className={clsx(
        'auth-flow-card w-full max-w-sm rounded-lg bg-content p-5 sm:p-6',
      )}
    >
      <AuthHeading icon={icon} brand={brand} title={title} description={description} action={action} />
      {children}
    </Container>
  );
}
