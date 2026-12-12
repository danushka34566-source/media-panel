import type { ReactNode } from 'react';
import Link from 'next/link';
import IconFull from '@/components/icons/IconFull';

export default function LegalPage({ title, introduction, children }: {
  title: string;
  introduction: string;
  children: ReactNode;
}) {
  return <article className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-2 py-10 sm:px-6 sm:py-16">
    <header className="flex flex-col gap-5">
      <Link href="/" prefetch={false} aria-label="Nileframe home" className="flex w-fit items-center gap-2.5 text-main">
        <IconFull width={28} includeTitle={false} />
        <span className="font-sans font-semibold">Nileframe</span>
      </Link>
      <div className="flex flex-col gap-2">
        <h1 className="font-sans text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="text-xs text-medium">Last updated December 12, 2026</p>
      </div>
      <p className="text-sm leading-7 text-medium">{introduction}</p>
    </header>
    <div className="flex flex-col gap-7 text-sm leading-7 [&_h2]:mb-2 [&_h2]:font-sans [&_h2]:text-base [&_h2]:font-semibold [&_p]:text-medium [&_a]:underline [&_a]:underline-offset-4">
      {children}
    </div>
    <nav aria-label="Legal pages" className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-5 text-xs text-medium">
      <Link href="/terms">Terms of Service</Link>
      <Link href="/privacy">Privacy Policy</Link>
      <Link href="/sign-in">Back to sign in</Link>
    </nav>
  </article>;
}
