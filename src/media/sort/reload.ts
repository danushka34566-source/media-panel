import { deleteCookie, getCookie, storeCookie } from '@/utility/cookie';
import { isShuffleRefreshPath } from './reload-path';
import {
  PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_RELOAD_REQUEST_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE,
} from '.';

export const SHUFFLE_RELOAD_PENDING = 'data-shuffle-reload-pending';
export const SHUFFLE_RELOAD_NAVIGATING = 'data-shuffle-reload-navigating';

// The root reload script runs before the feed HTML. If it is replacing an
// old order, leave the continuation to the client once the new seed commits.
export const SHUFFLE_GRID_PRELOAD = `(() => {
  if (document.documentElement.hasAttribute('${SHUFFLE_RELOAD_PENDING}')) return;
  const href = document.currentScript?.getAttribute('data-grid-next-page');
  if (!href) return;
  const url = new URL(href, document.baseURI).href;
  if (Array.from(document.head.querySelectorAll('link[rel="preload"][as="fetch"]'))
    .some(link => link.href === url)) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.setAttribute('as', 'fetch');
  link.crossOrigin = 'anonymous';
  link.setAttribute('fetchpriority', 'low');
  link.href = href;
  document.head.appendChild(link);
})();`;

// Register user intent before leaving the document. Navigation timing alone
// also calls script reloads and restored/discarded tabs "reload".
export const SHUFFLE_RELOAD_BEFORE_PAINT = `(() => {
  const ticketName = '${SHUFFLE_RELOAD_REQUEST_COOKIE}';
  const readCookies = () => document.cookie.split(';').map(cookie => cookie.trim());
  const currentPath = () => location.pathname + location.search;
  const eligible = () => /^(?:\\/$|\\/(?:grid|full)(?:\\/|$))/.test(location.pathname) &&
    !!document.querySelector('[data-shuffle-feed]');
  const preserve = () => readCookies().includes('${PRESERVE_SHUFFLE_ON_RELOAD_COOKIE}=1');
  const request = () => {
    if (!eligible() || preserve()) return;
    const ticket = ticketName + '=' + encodeURIComponent(currentPath());
    document.cookie = ticket + ';Path=/;Max-Age=15;SameSite=Lax';
    return ticket;
  };
  if (!window.__mediaShuffleRefreshListening) {
    window.__mediaShuffleRefreshListening = true;
    window.addEventListener('keydown', event => {
      if (event.isTrusted && (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')))
        request();
    }, { capture: true });
  }
  const navigation = performance.getEntriesByType?.('navigation')[0];
  const requested = readCookies().includes(ticketName + '=' + encodeURIComponent(currentPath()));
  if (!requested || navigation?.type === 'back_forward' || document.wasDiscarded || preserve() ||
      readCookies().includes('${SHUFFLE_ROTATED_ON_RELOAD_COOKIE}=1')) return;
  if (!/^(?:\\/$|\\/(?:grid|full)(?:\\/|$))/.test(location.pathname)) return;
  const root = document.documentElement;
  const page = location.pathname.startsWith('/grid') ? 'grid' : 'full';
  root.setAttribute('${SHUFFLE_RELOAD_PENDING}', page);
  setTimeout(() => root.removeAttribute('${SHUFFLE_RELOAD_PENDING}'), 15000);
})();`;

export const shouldRotateShuffleAfterNavigation = () => {
  const preserve = getCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE) === '1';
  const alreadyRotated = getCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE) === '1';
  const requested = getCookie(SHUFFLE_RELOAD_REQUEST_COOKIE) ===
    encodeURIComponent(window.location.pathname + window.location.search);
  if (preserve) { deleteCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE); }
  if (alreadyRotated) { deleteCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE); }
  if (requested) { deleteCookie(SHUFFLE_RELOAD_REQUEST_COOKIE); }
  const [navigation] = performance.getEntriesByType?.('navigation') ?? [];
  const type = (navigation as PerformanceNavigationTiming | undefined)?.type;
  return isShuffleRefreshPath(window.location.pathname) && requested && !preserve && !alreadyRotated &&
    type !== 'back_forward' && !(document as Document & { wasDiscarded?: boolean }).wasDiscarded;
};

export const reloadPreservingShuffle = () => {
  storeCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, '1', '/', 10);
  window.location.reload();
};

// Browser toolbar reloads have no reliable user-intent event. This explicit
// control and trusted refresh shortcuts never infer intent from a restored tab.
export const refreshShuffleFromUser = () => {
  if (!isShuffleRefreshPath(window.location.pathname) || !document.querySelector('[data-shuffle-feed]')) return;
  storeCookie(SHUFFLE_RELOAD_REQUEST_COOKIE,
    encodeURIComponent(window.location.pathname + window.location.search), '/', 15);
  window.location.reload();
};
