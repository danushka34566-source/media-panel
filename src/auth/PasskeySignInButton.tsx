'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import type { PublicKeyCredentialRequestOptionsJSON } from 'simplewebauthn-browser';
import { Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Spinner from '@/components/Spinner';
import ErrorNote from '@/components/ErrorNote';
import { SWR_KEYS } from '@/swr';
import { canUsePasskeys, passkeyErrorMessage, passkeyRequest } from './passkey-client';

export default function PasskeySignInButton({ disabled, onBusyChange }: {
  disabled?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => { setSupported(canUsePasskeys()); }, []);
  if (!supported) return null;
  return <div className="flex flex-col gap-2">
    <Button type="button" variant="outline" className="w-full" disabled={disabled || busy} aria-busy={busy}
      onClick={async () => {
        if (busy) return;
        setError(undefined);setBusy(true);onBusyChange?.(true);
        try {
          const { startAuthentication } = await import('simplewebauthn-browser');
          const { options, challengeId } = await passkeyRequest<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }>('authentication','POST',{});
          const response = await startAuthentication({ optionsJSON: options });
          await passkeyRequest('authentication/verification','POST',{ challengeId, response });
          await mutate(SWR_KEYS.GET_AUTH).catch(() => undefined);
          router.replace('/');router.refresh();
        } catch (cause) { setError(passkeyErrorMessage(cause)); }
        finally { setBusy(false);onBusyChange?.(false); }
      }}>
      {busy ? <Spinner size={14} /> : <Fingerprint data-icon="inline-start" />}
      Continue with a passkey
    </Button>
    {error && <ErrorNote>{error}</ErrorNote>}
  </div>;
}
