import { META_TITLE } from '@/app/config';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import Link from 'next/link';
import { clsx } from 'clsx/lite';
import IconFull from '@/components/icons/IconFull';

const headingFont = localFont({
  src: '../../public/fonts/InstrumentSans-variable.ttf',
  variable: '--font-auth-heading',
  weight: '400 700',
  display: 'swap',
  preload: false,
});

export default function AuthHeading({
  icon,
  title,
  description,
  action,
  brand = false,
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  brand?: boolean
}) {
  return (
    <div className={clsx(headingFont.variable, 'flex w-full flex-col items-center gap-2 text-center')}>
      {brand ? <Link href="/" prefetch={false} className="auth-brand mb-2 flex items-center justify-center" aria-label={`${META_TITLE} home`}>
        <span aria-hidden="true"><IconFull width={48} includeTitle={false} /></span>
      </Link> : <span className="flex size-8 items-center justify-center text-main" aria-hidden="true">{icon}</span>}
      <h1 className={clsx(brand && headingFont.className, brand
        ? 'text-2xl leading-tight font-semibold tracking-[-0.035em] text-main'
        : 'text-2xl font-semibold tracking-tight text-main')}>
        {title}
      </h1>
      {description &&
        <p className="max-w-xs text-sm leading-relaxed text-medium">
          {description}
        </p>}
      {action &&
        <p className="text-sm leading-relaxed text-medium">
          {action}
        </p>}
    </div>
  );
}
