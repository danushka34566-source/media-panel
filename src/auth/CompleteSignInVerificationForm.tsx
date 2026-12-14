'use client';

import ErrorNote from '@/components/ErrorNote';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { completePendingSignInVerificationAction } from './actions';
import { KEY_2FA_CODE_SENT, KEY_CREDENTIALS_SUCCESS, parseTwoFactorResponse, type TwoFactorMethod } from '.';
import AuthCodeField from './AuthCodeField';
import AuthEntryLayout from './AuthEntryLayout';
import AuthSubmitButton from './AuthSubmitButton';
import AuthVerificationMethodPicker, { type VerificationMethod } from './AuthVerificationMethodPicker';
import { FieldGroup } from '@/components/ui/field';
import VerificationSignOut from './VerificationSignOut';
import { useAppText } from '@/i18n/state/client';
import { PasskeyVerification, PasskeyVerificationStatus, type PasskeyVerificationHandle } from './PasskeySignInButton';

export default function CompleteSignInVerificationForm({ defaultMethod, availableMethods, callbackUrl, hasPasskeys = false }: {
  defaultMethod: TwoFactorMethod;
  availableMethods: TwoFactorMethod[];
  callbackUrl?: string;
  hasPasskeys?: boolean;
}) {
  const appText = useAppText();
  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passkeyRef = useRef<PasskeyVerificationHandle>(null);
  const initialized = useRef(false);
  const automaticPasskey = useRef(false);
  const [code, setCode] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<VerificationMethod>(hasPasskeys ? 'passkey' : defaultMethod);
  const resendRequested = useRef(false);
  const [response, action, pending] = useActionState(completePendingSignInVerificationAction, undefined);
  const state = parseTwoFactorResponse(response);
  const methods = state?.available ?? availableMethods;
  const method = selectedMethod === 'passkey' && hasPasskeys ? 'passkey'
    : selectedMethod !== 'passkey' && methods.includes(selectedMethod) ? selectedMethod : state?.preferred ?? defaultMethod;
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
    if (hasPasskeys && passkeyRef.current) {
      automaticPasskey.current = true;
      void passkeyRef.current.start();
      return;
    }
    if (defaultMethod !== 'authenticator' && formRef.current) {
      const data = new FormData(formRef.current);
      data.set('intent', 'resend-2fa');
      startTransition(() => action(data));
    }
  }, [action, defaultMethod, hasPasskeys]);
  useEffect(() => {
    if (pending || !resendRequested.current) return;
    if (state?.state === KEY_2FA_CODE_SENT) {
      // A failed or throttled resend must leave the current usable code intact.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCode('');
    }
    resendRequested.current = false;
  }, [pending, state?.state]);
  useEffect(() => { if (method !== 'passkey' && !pending && !passkeyBusy && !automaticPasskey.current) codeRef.current?.focus(); }, [pending, method, passkeyBusy]);

  return <AuthEntryLayout title={appText.auth.verifyTitle}
    description={method === 'passkey' ? 'Use your passkey to verify it’s you.' : method === 'authenticator' ? appText.auth.enterAuthenticatorCode : method === 'sms' ? appText.auth.enterSmsCode : appText.auth.enterEmailCode}>
    <form ref={formRef} action={action}>
      <FieldGroup>
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
        {error && <ErrorNote>{error}</ErrorNote>}
        <AuthVerificationMethodPicker method={method} availableMethods={methods} onChange={selectMethod}
          onPasskey={hasPasskeys ? () => { setSelectedMethod('passkey');void passkeyRef.current?.start(); } : undefined} disabled={pending || passkeyBusy}>
          {method === 'passkey' ? <PasskeyVerificationStatus busy={passkeyBusy} /> : <FieldGroup>
            <AuthCodeField id="twoFactorCode" label={appText.auth.verificationCode} inputRef={codeRef}
              value={code} onChange={setCode} disabled={pending || passkeyBusy} />
            <AuthSubmitButton disabled={pending || passkeyBusy || code.length !== 6}>Verify and continue</AuthSubmitButton>
            {method !== 'authenticator' && <AuthSubmitButton variant="ghost" name="intent" value="resend-2fa" disabled={pending || passkeyBusy}
              onClick={() => { resendRequested.current = true; }}>
              <RotateCw data-icon="inline-start" />{appText.auth.resendCode}
            </AuthSubmitButton>}
          </FieldGroup>}
        </AuthVerificationMethodPicker>
      </FieldGroup>
    </form>
    {hasPasskeys && <PasskeyVerification ref={passkeyRef} disabled={pending} onBusyChange={setPasskeyBusy}
      onFailure={() => {
        const wasAutomatic = automaticPasskey.current;
        automaticPasskey.current = false;
        const fallback = methods.includes('authenticator') ? 'authenticator' : 'email';
        setSelectedMethod(fallback);setCode('');
        if (fallback === 'email' && formRef.current) {
          const data = new FormData(formRef.current);data.set('twoFactorMethod',fallback);data.delete('twoFactorCode');data.set('intent','resend-2fa');
          startTransition(() => action(data));
        }
        return wasAutomatic;
      }} />}
    <VerificationSignOut disabled={pending || passkeyBusy} />
  </AuthEntryLayout>;
}
