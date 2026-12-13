'use client';

import { META_TITLE } from '@/app/config';
import { useActionState, useEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react';
import Spinner from '@/components/Spinner';
import { checkPanelSetupFieldAction, setupSuperAdminAction, setupWithGoogleAction } from './actions';
import { FiAlertCircle, FiArrowLeft, FiArrowRight, FiLock, FiTerminal } from 'react-icons/fi';
import { FcGoogle } from 'react-icons/fc';
import AuthPanelLayout, { AuthPanelHeading } from './AuthPanelLayout';
import { useAccountAvailability } from './useAccountAvailability';
import styles from './auth-panel.module.css';

const steps = [
  { label: 'Name', title: `Set up ${META_TITLE}`, description: `Create the first administrator for ${META_TITLE}.` },
  { label: 'Email', title: 'Add your email', description: 'Use an email address you can access.' },
  { label: 'Username', title: 'Choose a username', description: 'Use a username you’ll recognize when signing in.' },
  { label: 'Password', title: 'Set your password', description: 'Choose a password for your administrator account.' },
  { label: 'Verify', title: 'Verify setup', description: 'Enter the one-time code from your runtime logs.' },
];
const VERIFY_STEP = steps.length - 1;
const FORM_ID = 'panel-setup-form';

function SetupField({ label, status, error, 'aria-describedby': description, ...input }: ComponentProps<'input'> & {
  id: string;
  label: string;
  status?: string;
  error?: string;
}) {
  const messageId = `${input.id}-message`;
  const describedBy = [description, status || error ? messageId : undefined].filter(Boolean).join(' ');
  return <div className={styles.field}>
    <label htmlFor={input.id}>{label}</label>
    <input {...input} aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined} />
    <span id={messageId} aria-live="polite" className={styles.fieldMessage} data-error={error ? true : undefined}>
      {error || status}
    </span>
  </div>;
}

export default function SetupForm({ googleSignInEnabled = false }: { googleSignInEnabled?: boolean }) {
  const [response, action, localPending] = useActionState(setupSuperAdminAction, undefined);
  const [googleResponse, googleAction, googlePending] = useActionState(setupWithGoogleAction, undefined);
  const [step, setStep] = useState(0);
  const [google, setGoogle] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);
  const emailStatus = useAccountAvailability(checkPanelSetupFieldAction, 'email', email, step === 1);
  const usernameStatus = useAccountAvailability(checkPanelSetupFieldAction, 'username', username, step === 2);
  const hasName = Boolean(firstName.trim() && lastName.trim());
  const passwordsMatch = password === confirmPassword;
  const pending = localPending || googlePending;
  const setupError = google ? googleResponse : response;
  const current = steps[step];
  const verifying = step === VERIFY_STEP;
  const canContinue = [hasName, emailStatus.ready, usernameStatus.ready, password.length >= 8 && passwordsMatch][step];

  useEffect(() => {
    if (hasMoved.current) heading.current?.focus({ preventScroll: true });
  }, [step]);

  function goTo(next: number) {
    hasMoved.current = true;
    setStep(next);
  }

  function continueSetup(event: FormEvent<HTMLFormElement>) {
    if (verifying) return;
    event.preventDefault();
    if (canContinue) goTo(step + 1);
  }

  return <AuthPanelLayout labelledBy="setup-heading">
    <ol className={styles.progress} aria-label="Setup progress">
      {steps.map(({ label }, index) => (
        <li key={label} aria-current={index === step ? 'step' : undefined}
          data-complete={!google && index < step ? true : undefined}>
          {label}
        </li>
      ))}
    </ol>

    <div className={styles.details}>
      <AuthPanelHeading id="setup-heading" ref={heading} title={current.title} description={current.description} />

      <form id={FORM_ID} action={verifying ? (google ? googleAction : action) : undefined}
        method={verifying ? undefined : 'post'} onSubmit={continueSetup} className={styles.form}>
        {step === 0 && <div className={styles.fieldsPair}>
          <SetupField id="setup-first-name" name="firstName" label="First name" autoComplete="given-name"
            value={firstName} onChange={event => setFirstName(event.target.value)} maxLength={255} required />
          <SetupField id="setup-last-name" name="lastName" label="Last name" autoComplete="family-name"
            value={lastName} onChange={event => setLastName(event.target.value)} maxLength={255} required />
        </div>}
        {step === 1 && <SetupField id="setup-email" name="email" label="Email" type="email" autoComplete="email"
          value={email} onChange={event => setEmail(event.target.value)} error={emailStatus.error}
          status={emailStatus.message} maxLength={254} required />}
        {step === 2 && <SetupField id="setup-username" name="username" label="Username" autoComplete="username" value={username}
          onChange={event => setUsername(event.target.value)} error={usernameStatus.error}
          status={usernameStatus.message} autoCapitalize="none" spellCheck={false} maxLength={30} required />}
        {step === 3 && <>
          <div className={styles.fieldsPair}>
            <SetupField id="setup-password" name="password" label="Password" type="password" autoComplete="new-password"
              value={password} onChange={event => setPassword(event.target.value)} minLength={8} required />
            <SetupField id="setup-confirm-password" name="confirmPassword" label="Confirm password" type="password"
              autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}
              error={confirmPassword && !passwordsMatch ? 'Passwords do not match' : undefined} required />
          </div>
          <p className={styles.passwordHelp}>Use at least 8 characters, with uppercase and lowercase letters and a number.</p>
        </>}
        {verifying && <>
          {!google && <>
            <input type="hidden" name="firstName" value={firstName} />
            <input type="hidden" name="lastName" value={lastName} />
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="username" value={username} />
            <input type="hidden" name="password" value={password} />
            <input type="hidden" name="confirmPassword" value={confirmPassword} />
          </>}
          <div className={styles.logNote} id="setup-log-note">
            <FiTerminal aria-hidden="true" />
            <div>
              <strong>Where to find your code</strong>
              <p>Open the service logs in your hosting platform or terminal. Copy the value after <code>setup OTP</code>.</p>
            </div>
          </div>
          <SetupField id="setup-code" name="setupCode" label="One-time setup code" autoComplete="one-time-code"
            aria-describedby="setup-log-note" autoCapitalize="none" spellCheck={false} value={setupCode}
            onChange={event => setSetupCode(event.target.value)} maxLength={32} readOnly={pending} required />
          {setupError && <p className={styles.formError} role="alert"><FiAlertCircle aria-hidden="true" />{setupError}</p>}
        </>}

      </form>

      {step === 0 && googleSignInEnabled && <div className={styles.provider}>
        <div className={styles.divider}><span>or</span></div>
        <button type="button" className={styles.secondary} onClick={() => { setGoogle(true); goTo(VERIFY_STEP); }}>
          <FcGoogle aria-hidden="true" size={17} /> Continue with Google
        </button>
      </div>}
    </div>
    <footer className={styles.wizardFooter}>
      <div className={styles.actions}>
        {step > 0 && <button type="button" className={styles.back} disabled={pending}
          onClick={() => { goTo(google ? 0 : step - 1); setGoogle(false); }}>
          <FiArrowLeft aria-hidden="true" /> Back
        </button>}
        {verifying ? <button type="submit" form={FORM_ID} className={styles.primary} disabled={pending || !setupCode.trim()}>
          {pending ? <Spinner color="text" /> : <FiLock aria-hidden="true" />}
          {google ? 'Verify and continue with Google' : 'Create super admin'}
        </button> : <button type="submit" form={FORM_ID} className={styles.primary} disabled={!canContinue}>
          Continue <FiArrowRight aria-hidden="true" />
        </button>}
      </div>
    </footer>
  </AuthPanelLayout>;
}
