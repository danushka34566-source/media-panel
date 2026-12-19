import {
  getCanonicalAdminMediaPath,
  getMediaSearchQuery,
  isPathMedia,
  isPathSignIn,
  pathForSearch,
  PATH_ROOT,
  PATH_VERIFY_LOGIN,
} from '@/app/path';
import { readHeaderBackCheckpoint, saveHeaderBackCheckpoint } from './header-back-checkpoint';

function browserNavigation() {
  return (window as Window & {
    navigation?: EventTarget & {
      currentEntry: Pick<NavigationHistoryEntry, 'index' | 'key'> | null
      canGoBack?: boolean
      entries(): Pick<NavigationHistoryEntry, 'url' | 'key'>[]
    }
  }).navigation;
}

type Router = {
  back(): void
  replace(href: string): void
};

// Retain source metadata on every browser, including those with the Navigation
// API. It supplies a URL while that API's entry list is restoring after reload.
const previousUrlKey = 'mediaPanelPreviousUrl';
const previousEntryKey = 'mediaPanelPreviousEntryKey';
const hasPreviousEntryKey = 'mediaPanelHasPreviousEntry';
const entryKey = 'mediaPanelEntryKey';
const replacedUrlPrefix = 'media-panel:history-replaced:';
const legacyEntryChangeEvent = 'media-panel:history-entry-change';
let hasInitializedLegacyHistory = false;

function checkpointKeys() {
  let nativeKey: string | undefined;
  try { nativeKey = browserNavigation()?.currentEntry?.key; } catch {}
  return [history.state?.[entryKey], nativeKey];
}

export function currentHistoryKey(): string | undefined {
  return browserNavigation()?.currentEntry?.key || history.state?.[entryKey];
}

export function ensureLegacyHistoryTracking() {
  if (hasInitializedLegacyHistory) { return; }
  trackLegacyHistory();
  hasInitializedLegacyHistory = true;
}

export function subscribeToHistoryEntryChanges(onChange: () => void) {
  const navigation = browserNavigation();
  let subscribed = true;
  let notificationPending = false;
  const notify = () => {
    // Next updates history from an insertion effect. Let that commit settle
    // before a subscriber schedules a React update for the new entry.
    if (notificationPending) { return; }
    notificationPending = true;
    queueMicrotask(() => { notificationPending = false; if (subscribed) { onChange(); } });
  };

  navigation?.addEventListener?.('currententrychange', notify);
  window.addEventListener(legacyEntryChangeEvent, notify);
  window.addEventListener('popstate', notify);

  return () => {
    subscribed = false;
    navigation?.removeEventListener?.('currententrychange', notify);
    window.removeEventListener(legacyEntryChangeEvent, notify);
    window.removeEventListener('popstate', notify);
  };
}

export function trackLegacyHistory() {
  const history = window.history;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const newEntryKey = () => Math.random().toString(36).slice(2);
  if (!history.state?.[entryKey]) {
    replace({ ...history.state, [entryKey]: newEntryKey() }, '');
  }
  history.pushState = (state, title, url) => {
    push({
      ...state,
      [previousUrlKey]: location.href,
      [previousEntryKey]: history.state?.[entryKey],
      [hasPreviousEntryKey]: undefined,
      [entryKey]: newEntryKey(),
    }, title, url);
    window.dispatchEvent(new Event(legacyEntryChangeEvent));
  };
  history.replaceState = (state, title, url) => {
    const before = location.href;
    const key = history.state?.[entryKey] ?? newEntryKey();
    replace({
      ...state,
      [previousUrlKey]: history.state?.[previousUrlKey],
      [previousEntryKey]: history.state?.[previousEntryKey],
      [hasPreviousEntryKey]: history.state?.[hasPreviousEntryKey],
      [entryKey]: key,
    }, title, url);
    if (location.href !== before) {
      try { sessionStorage.setItem(replacedUrlPrefix + key, location.href); } catch {}
      window.dispatchEvent(new Event(legacyEntryChangeEvent));
    }
  };
}

function legacyPreviousUrl() {
  const state = history.state;
  if (state?.[previousEntryKey]) {
    try {
      const replacedUrl = sessionStorage.getItem(replacedUrlPrefix + state[previousEntryKey]);
      if (replacedUrl) { return replacedUrl; }
    } catch {}
  }
  return state?.[previousUrlKey];
}

function readPreviousHistory(): { available?: boolean; previous?: URL } {
  const navigation = browserNavigation();
  let available: boolean | undefined;
  if (navigation) {
    try {
      available = navigation.canGoBack;
      const entries = navigation.entries();
      const current = navigation.currentEntry;
      const index = current?.key
        ? entries.findIndex(entry => entry.key === current.key)
        : (current?.index ?? -1);
      available ??= index >= 0 ? index > 0 : undefined;
      // If the entire browser stack is exposed, index zero really is the
      // beginning (including an old entry pruned after a long browsing run).
      if (available === false && index === 0 && entries.length >= history.length) {
        return { available: false };
      }
      const url = index > 0 ? entries[index - 1]?.url : undefined;
      if (url) { return { available: true, previous: new URL(url, location.href) }; }
    } catch { /* Native Back can be available before its URL list is restored. */ }
  }
  try {
    // The Navigation API only sees a contiguous same-origin subset of the
    // browser stack. A recorded predecessor can still be traversable through
    // ordinary history.back() after that list was restored or truncated.
    const url = legacyPreviousUrl();
    if (url && history.length > 1) {
      return { available: true, previous: new URL(url, location.href) };
    }
  } catch { /* Ignore invalid metadata without breaking the persistent header. */ }
  if (history.length > 1 && history.state?.[hasPreviousEntryKey] === true) {
    return { available: true };
  }
  if (history.length > 1 && readHeaderBackCheckpoint(checkpointKeys()) === true) {
    return { available: true };
  }
  return { available };
}

// A true snapshot means native Back exists even though its destination URL
// is temporarily unavailable. The control can still use the real Back action.
export function getHeaderBackSnapshot(): string | true | undefined {
  const { previous, available } = readPreviousHistory();
  if (!previous) { return available === true ? true : undefined; }
  if (previous.origin !== location.origin || isPathSignIn(previous.pathname) ||
      previous.pathname === PATH_VERIFY_LOGIN) {
    return undefined;
  }
  // Separate visits can share a URL (including reload/navigation recovery).
  // The browser entry, rather than a different URL, makes Back meaningful.
  if (previous.href === location.href) { return available === true ? true : undefined; }
  return previous.pathname + previous.search + previous.hash;
}

export function getHeaderBackHref() {
  const snapshot = getHeaderBackSnapshot();
  return typeof snapshot === 'string' ? snapshot : undefined;
}

export function goBack(router: Router) {
  if (getHeaderBackSnapshot()) { router.back(); }
}

export function subscribeToHeaderBackChanges(onChange: () => void) {
  ensureLegacyHistoryTracking();
  const remember = () => saveHeaderBackCheckpoint(checkpointKeys(), Boolean(getHeaderBackSnapshot()));
  const notify = () => { remember(); onChange(); };
  const unsubscribe = subscribeToHistoryEntryChanges(notify);
  let frame: number | undefined;
  let timer: number | undefined;
  const refresh = () => {
    notify();
    if (frame !== undefined) { window.cancelAnimationFrame(frame); }
    window.clearTimeout(timer);
    frame = window.requestAnimationFrame(() => { frame = undefined; notify(); });
    timer = window.setTimeout(notify, 200);
  };
  const onVisibility = () => { if (!document.hidden) { refresh(); } else { remember(); } };
  remember();
  window.addEventListener('pagehide', remember);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    unsubscribe();
    if (frame !== undefined) { window.cancelAnimationFrame(frame); }
    window.clearTimeout(timer);
    window.removeEventListener('pageshow', refresh);
    window.removeEventListener('pagehide', remember);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export function resolveBackFallbackHref(
  fallbackHref: string,
  pathname: string,
  queryParam: string | null,
  matchPath: boolean | 'exact' = false,
) {
  if (matchPath || fallbackHref !== PATH_ROOT || !isPathMedia(pathname)) {
    return fallbackHref;
  }
  const query = getMediaSearchQuery(queryParam ?? undefined);
  return query ? pathForSearch(query) : fallbackHref;
}

export function goBackOrReplace(
  router: Router, fallbackHref: string, matchPath: boolean | 'exact' = false,
) {
  const { previous } = readPreviousHistory();
  const fallback = new URL(fallbackHref, location.href);
  if (previous?.origin === location.origin && (!matchPath || (
    getCanonicalAdminMediaPath(previous.pathname) ===
      getCanonicalAdminMediaPath(fallback.pathname) &&
    ((!fallback.search && matchPath !== 'exact') || previous.search === fallback.search) &&
    ((!fallback.hash && matchPath !== 'exact') || previous.hash === fallback.hash)
  ))) {
    router.back();
    return;
  }
  router.replace(resolveBackFallbackHref(
    fallbackHref,
    location.pathname,
    new URLSearchParams(location.search).get('query'),
    matchPath,
  ));
}
