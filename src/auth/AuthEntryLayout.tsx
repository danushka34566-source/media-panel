import type { ReactNode } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx/lite';
import { FieldDescription } from '@/components/ui/field';
import AuthHeading from './AuthHeading';

export default function AuthEntryLayout({
  title, description, action, className, children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return <div className={clsx('auth-entry-form', className)}>
    <AuthHeading brand title={title} description={description} action={action} />
    {children}
    <FieldDescription className="auth-legal-notice text-center">
      By clicking continue, you agree to our{' '}
      <Link href="/terms" prefetch={false} target="_blank" rel="noopener noreferrer">Terms of Service</Link>
      {' '}and{' '}
      <Link href="/privacy" prefetch={false} target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
    </FieldDescription>
  </div>;
}
