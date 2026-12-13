'use client';

import { Children, isValidElement, type ComponentProps } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { LoaderCircle } from 'lucide-react';

export default function AuthSubmitButton({ children, disabled, name = 'intent', value = 'submit', ...props }: ComponentProps<typeof Button>) {
  const { pending, data } = useFormStatus();
  const loading = pending && data?.get(name) === String(value);
  return <Button {...props} name={name} value={value} type="submit" disabled={pending || disabled} aria-busy={loading || undefined}>
    {loading && <LoaderCircle data-icon="inline-start" className="animate-spin" />}
    {loading ? Children.toArray(children).filter(child =>
      !isValidElement<{ 'data-icon'?: string }>(child) || !child.props['data-icon'],
    ) : children}
  </Button>;
}
