'use client';

import { useImperativeHandle, type Ref } from 'react';
import { Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Spinner from '@/components/Spinner';
import ErrorNote from '@/components/ErrorNote';
import usePasskeySignIn, { type PasskeySignInOptions } from './usePasskeySignIn';

export type PasskeyVerificationHandle = { start: () => Promise<void> };

export function PasskeyVerification({ ref, ...options }: PasskeySignInOptions & { ref?: Ref<PasskeyVerificationHandle> }) {
  const { start, error } = usePasskeySignIn(options);
  useImperativeHandle(ref, () => ({ start }), [start]);
  return error ? <ErrorNote>{error}</ErrorNote> : null;
}

export function PasskeyVerificationStatus({ busy }: { busy: boolean }) {
  return <div role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
    {busy && <Spinner size={14} color="dim" />}
    <span>{busy ? 'Waiting for your passkey…' : 'Preparing passkey verification…'}</span>
  </div>;
}

export default function PasskeySignInButton({ buttonRef, ...options }: PasskeySignInOptions & { buttonRef?: Ref<HTMLButtonElement> }) {
  const { busy, error, start } = usePasskeySignIn(options);
  return <div className="flex flex-col gap-2">
    <Button ref={buttonRef} type="button" variant="outline" className="w-full" disabled={options.disabled || busy} aria-busy={busy}
      onClick={() => void start()}>
      {busy ? <Spinner size={14} /> : <Fingerprint data-icon="inline-start" />}
      Continue with passkey
    </Button>
    {error && <ErrorNote>{error}</ErrorNote>}
  </div>;
}
