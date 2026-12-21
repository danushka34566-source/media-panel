'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AccessSubmitButton({
  children,
  pendingLabel,
  revoke = false,
}: {
  children: ReactNode;
  pendingLabel: string;
  revoke?: boolean;
}) {
  const { pending } = useFormStatus();
  return <Button
    type="submit"
    variant={revoke ? 'destructive' : 'default'}
    disabled={pending}
  >
    {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
    {pending ? pendingLabel : children}
  </Button>;
}
