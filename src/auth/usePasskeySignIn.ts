'use client';

import { useCallback, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import type { PublicKeyCredentialRequestOptionsJSON } from 'simplewebauthn-browser';
import { SWR_KEYS } from '@/swr';
import { canUsePasskeys, openPasskeyHome, passkeyErrorMessage, passkeyRequest } from './passkey-client';

export type PasskeySignInOptions = {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  shouldRedirect?: boolean;
  expectedIdentifier?: string;
  onFailure?: (error: unknown) => boolean | void;
};

export default function usePasskeySignIn({ disabled, onBusyChange, shouldRedirect = true, expectedIdentifier, onFailure }: PasskeySignInOptions) {
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef(false);
  const start = useCallback(async () => {
    if (active.current || disabled) return;
    setError(undefined);
    if (!canUsePasskeys()) {
      const error = new Error('Passkeys need a supported browser and a secure connection. Choose another sign-in method.');
      if (!onFailure?.(error)) setError(error.message);
      return;
    }
    active.current = true;setBusy(true);onBusyChange?.(true);
    try {
      const { startAuthentication } = await import('simplewebauthn-browser');
      const { options, challengeId } = await passkeyRequest<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }>('authentication','POST',{});
      const response = await startAuthentication({ optionsJSON: options });
      await passkeyRequest('authentication/verification','POST',{ challengeId, response,
        ...(expectedIdentifier ? { identifier: expectedIdentifier } : {}) });
      if (shouldRedirect) openPasskeyHome();
      else await mutate(SWR_KEYS.GET_AUTH);
    } catch (cause) { if (!onFailure?.(cause)) setError(passkeyErrorMessage(cause)); }
    finally { active.current = false;setBusy(false);onBusyChange?.(false); }
  }, [disabled, expectedIdentifier, mutate, onBusyChange, onFailure, shouldRedirect]);
  return { busy, error, start };
}
