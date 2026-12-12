'use client';

import type { ComponentProps } from 'react';

// Run during HTML parsing on document loads. React must receive inert markup
// during client navigation; browser effects belong in the calling component.
export default function InlineDocumentScript({ html, ...props }: {
  html: string;
} & Omit<ComponentProps<'script'>, 'children' | 'type' | 'dangerouslySetInnerHTML'>) {
  return <script {...props}
    type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
    suppressHydrationWarning
    dangerouslySetInnerHTML={{ __html: html }}
  />;
}
