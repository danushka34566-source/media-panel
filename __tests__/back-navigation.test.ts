import {
  currentHistoryKey, getHeaderBackHref, getHeaderBackSnapshot, goBack, goBackOrReplace, trackLegacyHistory,
} from '@/utility/back-navigation';
import { fireEvent, render } from '@testing-library/react';
import MediaEscapeHandler from '@/media/MediaEscapeHandler';
import BackLink from '@/components/BackLink';
import { createElement } from 'react';
import { saveHeaderBackCheckpoint } from '@/utility/header-back-checkpoint';

jest.mock('next/navigation', () => ({
  usePathname: () => location.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(location.search),
}));
jest.mock('next/link', () => function Link({ children, href, onNavigate }: {
  children: React.ReactNode
  href: string
  onNavigate: (event: React.MouseEvent<HTMLAnchorElement>) => void
}) {
  return createElement('a', {
    href,
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (!event.ctrlKey && !event.metaKey) { onNavigate(event); }
    },
  }, children);
});
jest.mock('../src/tag', () => ({ TAG_PRIVATE: 'private' }));
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({ shouldRespondToKeyboardCommands: true }),
}));

const router = { back: jest.fn(), replace: jest.fn() };
const origin = window.location.origin;
const nativeNavigation = Object.getOwnPropertyDescriptor(window, 'navigation');

it('keeps native Back available after a restored entry loses temporary predecessor metadata', () => {
  const state = history.state;
  const length = Object.getOwnPropertyDescriptor(history, 'length');
  Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  Object.defineProperty(history, 'length', { configurable: true, value: 7 });
  History.prototype.replaceState.call(history, { mediaPanelEntryKey: 'closed-browser-entry' }, '', location.href);
  saveHeaderBackCheckpoint(['closed-browser-entry'], true);
  try {
    expect(getHeaderBackSnapshot()).toBe(true);
    expect(getHeaderBackHref()).toBeUndefined();
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    Object.defineProperty(history, 'length', { configurable: true, value: 1 });
    expect(getHeaderBackSnapshot()).toBeUndefined();
  } finally {
    localStorage.clear();
    History.prototype.replaceState.call(history, state, '', location.href);
    if (length) Object.defineProperty(history, 'length', length);
    else Reflect.deleteProperty(history, 'length');
  }
});

afterEach(() => {
  jest.clearAllMocks();
  if (nativeNavigation) { Object.defineProperty(window, 'navigation', nativeNavigation); }
  else { Reflect.deleteProperty(window, 'navigation'); }
});

function setPrevious(url?: string) {
  Object.defineProperty(window, 'navigation', { configurable: true, value: {
    currentEntry: { index: url ? 1 : 0 },
    entries: () => url ? [{ url }, { url: location.href }] : [{ url: location.href }],
  } });
}

it.each([undefined, 'https://example.org/full',
  origin + '/sign-in?callbackUrl=/full', origin + '/verify-login',
])('hides the header Back control when the prior entry is %s', previous => {
  const originalUrl = location.href;
  history.replaceState(null, '', '/full');
  setPrevious(previous);
  try {
    expect(getHeaderBackHref()).toBeUndefined();
  } finally {
    history.replaceState(null, '', originalUrl);
  }
});

it('returns to the actual previous entry including its filters and page', () => {
  setPrevious(origin + '/admin/media?page=4#library');
  goBackOrReplace(router, '/admin/media', true);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

it('lets the saved feed anchor own scroll restoration during browser Back', () => {
  jest.useFakeTimers();
  setPrevious();
  const mode = Object.getOwnPropertyDescriptor(history, 'scrollRestoration');
  let key = `media-panel:scroll:${location.pathname}${location.search}`;
  Object.defineProperty(history, 'scrollRestoration', {
    configurable: true, writable: true, value: 'auto',
  });
  const view = render(createElement(MediaEscapeHandler));
  if (currentHistoryKey()) { key += '#' + currentHistoryKey(); }
  try {
    fireEvent.popState(window);
    expect(history.scrollRestoration).toBe('auto');
    sessionStorage.setItem(key, JSON.stringify({ top: 1200, anchorId: 'card' }));
    fireEvent.popState(window);
    expect(history.scrollRestoration).toBe('manual');
    jest.runOnlyPendingTimers();
    expect(history.scrollRestoration).toBe('auto');
  } finally {
    view.unmount();
    sessionStorage.removeItem(key);
    if (mode) { Object.defineProperty(history, 'scrollRestoration', mode); }
    else { Reflect.deleteProperty(history, 'scrollRestoration'); }
    jest.useRealTimers();
  }
});

it('returns to a previous library page on the legacy URL', () => {
  setPrevious(origin + '/admin/photos?page=4');
  goBackOrReplace(router, '/admin/media', true);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

it.each([undefined, 'https://example.org/page'])('uses the local parent on direct or external entry', url => {
  setPrevious(url);
  goBackOrReplace(router, '/album/trip');
  expect(router.replace).toHaveBeenCalledWith('/album/trip');
});

it.each(['header link', 'Escape'])('opens the search from a direct detail via %s', control => {
  setPrevious();
  const initialUrl = location.href;
  history.replaceState(null, '', '/UsKSGcbt?sort=takenAt&query=+rain+%26+shine+&query=ignored');
  try {
    if (control === 'Escape') {
      render(createElement(MediaEscapeHandler));
      fireEvent.keyDown(window, { key: 'Escape' });
    } else {
      const view = render(createElement(BackLink, { href: '/' }, 'Go back'));
      fireEvent.click(view.getByRole('link', { name: 'Go back' }));
    }
    expect(router.replace).toHaveBeenCalledWith('/search?query=rain+%26+shine');
    expect(router.back).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, '', initialUrl);
  }
});

it('provides the search link for native back-link actions', () => {
  setPrevious();
  const initialUrl = location.href;
  history.replaceState(null, '', '/UsKSGcbt?sort=takenAt&query=rain+%26+shine');
  try {
    const view = render(createElement(BackLink, { href: '/' }, 'Go back'));
    const link = view.getByRole('link', { name: 'Go back' });

    expect(link.getAttribute('href')).toBe('/search?query=rain+%26+shine');
    expect(fireEvent.contextMenu(link)).toBe(true);
    link.setAttribute('target', '_blank');
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, '', initialUrl);
  }
});

it('returns to the previous entry from a search detail when one exists', () => {
  setPrevious(origin + '/previous');
  const initialUrl = location.href;
  history.replaceState(null, '', '/UsKSGcbt?query=rain');
  try {
    goBackOrReplace(router, '/');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, '', initialUrl);
  }
});

it('keeps an explicitly labelled return destination', () => {
  setPrevious(origin + '/admin/users?page=2');
  goBackOrReplace(router, '/admin/users?page=3', true);
  expect(router.replace).toHaveBeenCalledWith('/admin/users?page=3');
});

it('returns to the user list when the prior entry is another editor', () => {
  setPrevious(origin + '/admin/users?user=123');
  goBackOrReplace(router, '/admin/users', 'exact');
  expect(router.replace).toHaveBeenCalledWith('/admin/users');
});

it('retains legacy entry identity across replace and records the source of pushes', () => {
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  try {
    trackLegacyHistory();
    history.replaceState({ framework: 'current' }, '', '/search?query=trip');
    const sourceKey = currentHistoryKey();
    history.pushState({ framework: 'next' }, '', '/photo');
    const detailKey = currentHistoryKey();
    expect(detailKey).not.toBe(sourceKey);
    history.replaceState({ framework: 'updated' }, '', '/photo');
    expect(currentHistoryKey()).toBe(detailKey);
    expect(history.state.framework).toBe('updated');
    goBackOrReplace(router, '/search', true);
    expect(router.back).toHaveBeenCalledTimes(1);
  } finally {
    history.pushState = pushState;
    history.replaceState = replaceState;
    history.replaceState(state, '', initialUrl);
  }
});

it('initializes history tracking when the persistent navigation mounts', () => {
  Reflect.deleteProperty(window, 'navigation');
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  try {
    history.replaceState({ __NA: true }, '', '/search?query=summer');
    const { rerender } = render(createElement(MediaEscapeHandler));
    const sourceKey = currentHistoryKey();
    expect(sourceKey).toBeTruthy();

    history.pushState({ __NA: true }, '', '/album/trips/first');
    expect(currentHistoryKey()).not.toBe(sourceKey);
    expect(history.state.__NA).toBe(true);
    rerender(createElement(MediaEscapeHandler));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(router.back).toHaveBeenCalledTimes(1);
  } finally {
    history.pushState = pushState;
    history.replaceState = replaceState;
    history.replaceState(state, '', initialUrl);
  }
});

it('traverses two detail pages back to search and forward in order', async () => {
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  const traversed = () => new Promise<void>(resolve =>
    window.addEventListener('popstate', () => resolve(), { once: true }));
  const browserRouter = { back: () => history.back(), replace: router.replace };
  try {
    trackLegacyHistory();
    history.replaceState(null, '', '/search?query=summer');
    history.pushState(null, '', '/album/trips/first');
    history.pushState(null, '', '/album/trips/second');
    for (const expected of ['/album/trips/first', '/search?query=summer']) {
      const finished = traversed();
      goBackOrReplace(browserRouter, '/album/trips');
      await finished;
      expect(location.pathname + location.search).toBe(expected);
    }
    for (const expected of ['/album/trips/first', '/album/trips/second']) {
      const finished = traversed();
      history.forward();
      await finished;
      expect(location.pathname).toBe(expected);
    }
  } finally {
    history.pushState = pushState;
    history.replaceState = replaceState;
    history.replaceState(state, '', initialUrl);
  }
});

it('recognizes a replaced previous entry after traversing forward', async () => {
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  const traversed = () => new Promise<void>(resolve =>
    window.addEventListener('popstate', () => resolve(), { once: true }));
  try {
    trackLegacyHistory();
    history.replaceState(null, '', '/search');
    history.pushState(null, '', '/photo');
    let finished = traversed();
    history.back();
    await finished;
    history.replaceState(null, '', '/grid');
    finished = traversed();
    history.forward();
    await finished;
    goBackOrReplace(router, '/grid', true);
    expect(router.back).toHaveBeenCalledTimes(1);
  } finally {
    history.pushState = pushState;
    history.replaceState = replaceState;
    history.replaceState(state, '', initialUrl);
  }
});

it('retains fallback entry metadata when the browser has the Navigation API', () => {
  setPrevious(origin + '/grid');
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  try {
    trackLegacyHistory();
    const sourceKey = history.state.mediaPanelEntryKey;
    history.pushState({ __NA: true }, '', '/next');
    expect(sourceKey).toBeTruthy();
    expect(history.state.mediaPanelEntryKey).not.toBe(sourceKey);
    expect(history.state.mediaPanelPreviousEntryKey).toBe(sourceKey);
    expect(history.state.mediaPanelPreviousUrl).toBe(initialUrl);
    expect(history.state.__NA).toBe(true);
  } finally {
    history.pushState = pushState;
    history.replaceState = replaceState;
    history.replaceState(state, '', initialUrl);
  }
});

it('resolves a restored native list by current entry key', () => {
  Object.defineProperty(window, 'navigation', { configurable: true, value: {
    canGoBack: true, currentEntry: { index: 39, key: 'current' },
    entries: () => [{ key: 'older', url: origin + '/older' }, { key: 'current', url: location.href }],
  } });
  expect(getHeaderBackHref()).toBe('/older');
});

it('retains an actual recorded predecessor outside the native API entry list', () => {
  const state = history.state;
  History.prototype.replaceState.call(history, {
    mediaPanelEntryKey: 'restored-current', mediaPanelPreviousEntryKey: 'earlier',
    mediaPanelPreviousUrl: origin + '/earlier',
  }, '', location.href);
  Object.defineProperty(window, 'navigation', { configurable: true, value: {
    canGoBack: false, currentEntry: { index: 0, key: 'native-current' },
    entries: () => [{ key: 'native-current', url: location.href }],
  } });
  const length = Object.getOwnPropertyDescriptor(history, 'length');
  Object.defineProperty(history, 'length', { configurable: true, value: 8 });
  try {
    expect(getHeaderBackHref()).toBe('/earlier');
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  } finally {
    History.prototype.replaceState.call(history, state, '', location.href);
    if (length) { Object.defineProperty(history, 'length', length); }
    else { Reflect.deleteProperty(history, 'length'); }
  }
});

it('hides Back at a confirmed first entry when older entries were pruned', () => {
  const state = history.state;
  const length = Object.getOwnPropertyDescriptor(history, 'length');
  History.prototype.replaceState.call(history, {
    mediaPanelEntryKey: 'first-retained', mediaPanelPreviousUrl: origin + '/evicted', mediaPanelHasPreviousEntry: true,
  }, '', location.href);
  Object.defineProperty(history, 'length', { configurable: true, value: 3 });
  Object.defineProperty(window, 'navigation', { configurable: true, value: {
    canGoBack: false, currentEntry: { index: 0, key: 'first-retained' },
    entries: () => ['first-retained', 'forward-one', 'forward-two'].map(key => ({ key, url: location.href })),
  } });
  saveHeaderBackCheckpoint(['first-retained'], true);
  try {
    expect(getHeaderBackSnapshot()).toBeUndefined();
    goBack(router);
    expect(router.back).not.toHaveBeenCalled();
  } finally {
    localStorage.clear();
    History.prototype.replaceState.call(history, state, '', location.href);
    if (length) { Object.defineProperty(history, 'length', length); }
    else { Reflect.deleteProperty(history, 'length'); }
  }
});

it('uses confirmed Back availability without choosing between repeated legacy URLs', () => {
  Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  const state = history.state;
  const length = Object.getOwnPropertyDescriptor(history, 'length');
  Object.defineProperty(history, 'length', { configurable: true, value: 5 });
  History.prototype.replaceState.call(history, { mediaPanelHasPreviousEntry: true }, '', location.href);
  try {
    expect(getHeaderBackSnapshot()).toBe(true);
    expect(getHeaderBackHref()).toBeUndefined();
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    Object.defineProperty(history, 'length', { configurable: true, value: 1 });
    expect(getHeaderBackSnapshot()).toBeUndefined();
  } finally {
    History.prototype.replaceState.call(history, state, '', location.href);
    if (length) { Object.defineProperty(history, 'length', length); }
    else { Reflect.deleteProperty(history, 'length'); }
  }
});

it('keeps confirmed availability through framework replacement and clears it on a new entry', () => {
  const { pushState, replaceState, state } = history;
  const initialUrl = location.href;
  History.prototype.replaceState.call(history, { mediaPanelHasPreviousEntry: true }, '', initialUrl);
  try {
    trackLegacyHistory();
    history.replaceState({ __NA: true }, '', initialUrl);
    expect(history.state.mediaPanelHasPreviousEntry).toBe(true);
    history.pushState({ ...history.state }, '', '/next');
    expect(history.state.mediaPanelHasPreviousEntry).toBeUndefined();
    expect(history.state.mediaPanelPreviousUrl).toBe(initialUrl);
  } finally {
    history.pushState = pushState; history.replaceState = replaceState;
    History.prototype.replaceState.call(history, state, '', initialUrl);
  }
});

it('keeps Back for a distinct native entry at the same URL', () => {
  setPrevious(location.href);
  expect(getHeaderBackSnapshot()).toBe(true);
  expect(getHeaderBackHref()).toBeUndefined();
  goBack(router);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

it('keeps native hash history available instead of treating it as an empty trail', () => {
  const initialUrl = location.href;
  history.replaceState(null, '', '/full#second');
  setPrevious(origin + '/full#first');
  try {
    expect(getHeaderBackHref()).toBe('/full#first');
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
  } finally {
    history.replaceState(null, '', initialUrl);
  }
});

it.each([false, true])('uses native Back while its destination list is unavailable (throws: %s)', throws => {
  const state = history.state;
  History.prototype.replaceState.call(history, null, '', location.href);
  const navigation = {
    canGoBack: true, currentEntry: { index: -1, key: 'current' },
    entries: () => { if (throws) { throw new Error('List restoring'); } return []; },
  };
  Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
  try {
    expect(getHeaderBackSnapshot()).toBe(true);
    expect(getHeaderBackHref()).toBeUndefined();
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    navigation.canGoBack = false;
    expect(getHeaderBackSnapshot()).toBeUndefined();
    goBack(router);
    expect(router.back).toHaveBeenCalledTimes(1);
  } finally {
    History.prototype.replaceState.call(history, state, '', location.href);
  }
});
