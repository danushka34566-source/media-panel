'use client';

import ErrorNote from '@/components/ErrorNote';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { completePendingSignInVerificationAction } from './actions';
import { KEY_2FA_CODE_SENT, KEY_CREDENTIALS_SUCCESS, parseTwoFactorResponse, type TwoFactorMethod } from '.';
import AuthCodeField from './AuthCodeField';
import AuthEntryLayout from './AuthEntryLayout';
import AuthSubmitButton from './AuthSubmitButton';
import AuthVerificationMethodPicker from './AuthVerificationMethodPicker';
import { FieldGroup } from '@/components/ui/field';
import VerificationSignOut from './VerificationSignOut';
import { useAppText } from '@/i18n/state/client';
import PasskeySignInButton from './PasskeySignInButton';

export default function CompleteSignInVerificationForm({ defaultMethod, availableMethods, callbackUrl, hasPasskeys = false }: {
  defaultMethod: TwoFactorMethod;
  availableMethods: TwoFactorMethod[];
  callbackUrl?: string;
  hasPasskeys?: boolean;
}) {
  const appText = useAppText();
  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const initialized = useRef(false);
  const [code, setCode] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState(defaultMethod);
  const resendRequested = useRef(false);
  const [response, action, pending] = useActionState(completePendingSignInVerificationAction, undefined);
  const state = parseTwoFactorResponse(response);
  const methods = state?.available ?? availableMethods;
  const method = methods.includes(selectedMethod) ? selectedMethod : state?.preferred ?? defaultMethod;
  const error = state?.error ?? (response && response !== KEY_CREDENTIALS_SUCCESS && !state ? response : undefined);

  function selectMethod(next: TwoFactorMethod) {
    if (pending || passkeyBusy) return;
    setSelectedMethod(next);
    setCode('');
    resendRequested.current = false;
    if (next !== 'authenticator' && formRef.current) {
      const data = new FormData(formRef.current);
      data.set('twoFactorMethod', next);
      data.delete('twoFactorCode');
      data.set('intent', 'resend-2fa');
      startTransition(() => action(data));
    }
  }
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (defaultMethod !== 'authenticator' && formRef.current) {
      const data = new FormData(formRef.current);
      data.set('intent', 'resend-2fa');
      startTransition(() => action(data));
    }
  }, [action, defaultMethod]);
  useEffect(() => {
    if (pending || !resendRequested.current) return;
    if (state?.state === KEY_2FA_CODE_SENT) {
      // A failed or throttled resend must leave the current usable code intact.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCode('');
    }
    resendRequested.current = false;
  }, [pending, state?.state]);
  useEffect(() => { if (!pending) codeRef.current?.focus(); }, [pending, method]);

  return <AuthEntryLayout title={appText.auth.verifyTitle}
    description={method === 'authenticator' ? appText.auth.enterAuthenticatorCode : method === 'sms' ? appText.auth.enterSmsCode : appText.auth.enterEmailCode}>
    <form ref={formRef} action={action}>
      <FieldGroup>
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
        {error && <ErrorNote>{error}</ErrorNote>}
        <AuthVerificationMethodPicker method={method} availableMethods={methods} onChange={selectMethod} disabled={pending || passkeyBusy}>
          <FieldGroup>
            <AuthCodeField id="twoFactorCode" label={appText.auth.verificationCode} inputRef={codeRef}
              value={code} onChange={setCode} disabled={pending || passkeyBusy} />
            <AuthSubmitButton disabled={pending || passkeyBusy || code.length !== 6}>Verify and continue</AuthSubmitButton>
            {method !== 'authenticator' && <AuthSubmitButton variant="ghost" name="intent" value="resend-2fa" disabled={pending || passkeyBusy}
              onClick={() => { resendRequested.current = true; }}>
              <RotateCw data-icon="inline-start" />{appText.auth.resendCode}
            </AuthSubmitButton>}
          </FieldGroup>
        </AuthVerificationMethodPicker>
      </FieldGroup>
    </form>
    {hasPasskeys && <PasskeySignInButton disabled={pending} onBusyChange={setPasskeyBusy} />}
    <VerificationSignOut disabled={pending || passkeyBusy} />
  </AuthEntryLayout>;
}
