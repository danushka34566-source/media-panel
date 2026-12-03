import { useSyncExternalStore } from 'react';

const mediaQuery = () => typeof window === 'undefined'
  ? undefined
  : window.matchMedia?.('(prefers-reduced-motion: reduce)');

const subscribe = (onChange: () => void) => {
  const query = mediaQuery();
  if (query?.addEventListener) {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  query?.addListener?.(onChange);
  return () => query?.removeListener?.(onChange);
};

const getSnapshot = () => mediaQuery()?.matches ?? false;
const getServerSnapshot = () => false;

export default function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
