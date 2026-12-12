'use client';

import { useEffect } from 'react';
import { preload } from 'react-dom';
import InlineDocumentScript from '@/components/InlineDocumentScript';
import { SHUFFLE_GRID_PRELOAD, SHUFFLE_RELOAD_PENDING } from './sort/reload';

export default function ShuffleGridPreload({ href, shuffleSeed }: {
  href: string;
  shuffleSeed?: string;
}) {
  useEffect(() => {
    const root = document.documentElement;
    const url = new URL(href, document.baseURI).href;
    let active = true;
    const start = () => {
      if (!active || root.hasAttribute(SHUFFLE_RELOAD_PENDING)) return;
      // A pending reload may replace this cursor. Never preload its old seed
      // after the fresh feed has committed, even before effect cleanup runs.
      if (shuffleSeed && document.querySelector('[data-shuffle-feed]')
        ?.getAttribute('data-shuffle-feed') !== shuffleSeed) return;
      observer.disconnect();
      const existing = Array.from(document.head.querySelectorAll<HTMLLinkElement>(
        'link[rel="preload"][as="fetch"]',
      )).some(link => link.href === url);
      if (!existing) preload(href, { as: 'fetch', crossOrigin: 'anonymous', fetchPriority: 'low' });
    };
    const observer = new MutationObserver(start);
    observer.observe(root, {
      attributes: true,
      subtree: true,
      attributeFilter: [SHUFFLE_RELOAD_PENDING, 'data-shuffle-feed'],
    });
    start();
    return () => { active = false; observer.disconnect(); };
  }, [href, shuffleSeed]);

  return <InlineDocumentScript html={SHUFFLE_GRID_PRELOAD} data-grid-next-page={href} />;
}
