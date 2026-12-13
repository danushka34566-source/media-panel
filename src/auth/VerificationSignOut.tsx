'use client';

import { useState } from 'react';
import ErrorNote from '@/components/ErrorNote';
import { PATH_SIGN_IN } from '@/app/path';
import { signOutAction } from './actions';
import AuthSubmitButton from './AuthSubmitButton';

export default function VerificationSignOut({ disabled }: { disabled?: boolean }) {
  const [error, setError] = useState('');
  return <>
    {error && <ErrorNote>{error}</ErrorNote>}
    <form action={async () => {
      setError('');
      try { await signOutAction(); window.location.replace(PATH_SIGN_IN); }
      catch { setError('Could not sign out. Please try again.'); }
    }}>
      <AuthSubmitButton variant="link" className="w-full" disabled={disabled}>Sign out</AuthSubmitButton>
    </form>
  </>;
}
