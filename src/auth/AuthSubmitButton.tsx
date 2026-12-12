'use client';

import type { ComponentProps } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import Spinner from '@/components/Spinner';

export default function AuthSubmitButton({ children, disabled, ...props }: ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return <Button {...props} type="submit" disabled={pending || disabled}>
    {pending && <span data-icon="inline-start"><Spinner color="text" /></span>}
    {children}
  </Button>;
}
