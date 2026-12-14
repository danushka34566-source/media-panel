'use client';

import { useRef, useState, type Ref } from 'react';
import { useSWRConfig } from 'swr';
import type { PublicKeyCredentialRequestOptionsJSON } from 'simplewebauthn-browser';
import { Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Spinner from '@/components/Spinner';
import ErrorNote from '@/components/ErrorNote';
import { SWR_KEYS } from '@/swr';
import { canUsePasskeys, openPasskeyHome, passkeyErrorMessage, passkeyRequest } from './passkey-client';

export default function PasskeySignInButton({ disabled, onBusyChange, shouldRedirect = true, buttonRef, expectedIdentifier, onFailure }: {
  disabled?: boolean; onBusyChange?: (busy: boolean) => void; shouldRedirect?: boolean;
  buttonRef?: Ref<HTMLButtonElement>; expectedIdentifier?: string;
  onFailure?: (error: unknown) => boolean | void;
}) {
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef(false);
  return <div className="flex flex-col gap-2">
    <Button ref={buttonRef} type="button" variant="outline" className="w-full" disabled={disabled || busy} aria-busy={busy}
      onClick={async () => {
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
      }}>
      {busy ? <Spinner size={14} /> : <Fingerprint data-icon="inline-start" />}
      Continue with a passkey
    </Button>
    {error && <ErrorNote>{error}</ErrorNote>}
  </div>;
}
