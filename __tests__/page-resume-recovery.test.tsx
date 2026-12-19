import { act, fireEvent, render } from '@testing-library/react';
import PageResumeRecovery from '@/app/PageResumeRecovery';
import { rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import {
  PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_RELOAD_REQUEST_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE,
} from '@/media/sort';
import { reloadPreservingShuffle, SHUFFLE_RELOAD_BEFORE_PAINT, SHUFFLE_RELOAD_NAVIGATING, SHUFFLE_RELOAD_PENDING } from '@/media/sort/reload';
import { announceMediaNavigationStart } from '@/media/detail-navigation-status';

const mockRefresh = jest.fn();
const mockRouter = { refresh: mockRefresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('../src/app/path', () => ({}));
jest.mock('../src/media/sort/shuffle-actions', () => ({ rotateShuffleSeedAction: jest.fn(async () => 'fresh-seed') }));
jest.mock('../src/media/sort/reload', () => ({
  ...jest.requireActual('../src/media/sort/reload'),
  reloadPreservingShuffle: jest.fn(),
}));

const runBeforePaint = (path: string, requested = false) => {
  const url = new URL(path, 'http://localhost');
  window.history.replaceState(null, '', url.pathname + url.search);
  if (requested) document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=${encodeURIComponent(url.pathname + url.search)};Path=/`;
  new Function(SHUFFLE_RELOAD_BEFORE_PAINT)();
};
afterEach(() => {
  for (const name of [SHUFFLE_RELOAD_REQUEST_COOKIE,PRESERVE_SHUFFLE_ON_RELOAD_COOKIE,SHUFFLE_ROTATED_ON_RELOAD_COOKIE])
    document.cookie = `${name}=;Path=/;Max-Age=0`;
  window.history.replaceState(null, '', '/');
});

it.each([
  ['reload', undefined, false],
  ['reload', SHUFFLE_RELOAD_REQUEST_COOKIE, true],
  ['reload', PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, false],
  ['reload', SHUFFLE_ROTATED_ON_RELOAD_COOKIE, false],
  ['back_forward', undefined, false],
  ['navigate', undefined, false],
] as const)('checks navigation type %s with reload marker %s only once', (type, marker, shouldRotate) => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type }],
  });
  jest.mocked(rotateShuffleSeedAction).mockClear();
  if (marker) { document.cookie = `${marker}=${marker === SHUFFLE_RELOAD_REQUEST_COOKIE ? encodeURIComponent('/grid/shuffle') : '1'};Path=/`; }
  jest.useFakeTimers({ doNotFake: ['performance'] });
  try {
    runBeforePaint('/grid/shuffle');
    expect(document.documentElement.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(shouldRotate);
    const view = render(<PageResumeRecovery />, { reactStrictMode: true });
    expect(rotateShuffleSeedAction).toHaveBeenCalledTimes(shouldRotate ? 1 : 0);
    if (marker) { expect(document.cookie).not.toContain(marker); }
    view.unmount();
  } finally {
    document.documentElement.removeAttribute(SHUFFLE_RELOAD_PENDING);
    jest.useRealTimers();
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
  }
});

it.each([
  '/grid/shuffle', '/full/shuffle',
])('reveals %s only after the new order commits', async pathname => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type: 'reload' }],
  });
  jest.useFakeTimers({ doNotFake: ['performance'] });
  const root = document.documentElement;
  let resolveRotation!: (seed: string) => void;
  const rotation = new Promise<string>(resolve => { resolveRotation = resolve; });
  jest.mocked(rotateShuffleSeedAction).mockReturnValueOnce(rotation);
  const page = (seed: string) => <>
    <PageResumeRecovery />
    <main data-page-content><div data-shuffle-feed={seed} /></main>
  </>;
  try {
    runBeforePaint(pathname, true);
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(true);
    const view = render(page('old-seed'));
    await act(async () => { resolveRotation('fresh-seed'); });
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(true);
    await act(async () => { view.rerender(page('fresh-seed')); });
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
    view.unmount();
  } finally {
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
    jest.useRealTimers();
  }
});

it.each(['/full', '/grid', '/search?query=fixture', '/media-id'])(
  'does not refresh an ordered or non-feed route after reloading %s',
  path => {
    const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
    Object.defineProperty(performance, 'getEntriesByType', {
      configurable: true, value: () => [{ type: 'reload' }],
    });
    jest.useFakeTimers({ doNotFake: ['performance'] });
    jest.mocked(rotateShuffleSeedAction).mockClear();
    try {
      runBeforePaint(path);
      const view = render(<>
        <PageResumeRecovery />
        <main data-page-content>Existing content</main>
      </>);
      expect(view.getByText('Existing content')).toBeTruthy();
      expect(rotateShuffleSeedAction).not.toHaveBeenCalled();
      expect(document.documentElement.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
      view.unmount();
    } finally {
      document.documentElement.removeAttribute(SHUFFLE_RELOAD_PENDING);
      if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
      else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
      jest.useRealTimers();
    }
  },
);

it('does not manufacture a manual refresh ticket from a browser or script reload', () => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', { configurable: true, value: () => [{ type: 'reload' }] });
  jest.mocked(rotateShuffleSeedAction).mockClear();
  try {
    runBeforePaint('/grid/shuffle');
    expect(document.cookie).not.toContain(SHUFFLE_RELOAD_REQUEST_COOKIE);
    const view = render(<PageResumeRecovery />);
    expect(rotateShuffleSeedAction).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    if (prior) Object.defineProperty(performance, 'getEntriesByType', prior);
    else Reflect.deleteProperty(performance, 'getEntriesByType');
  }
});

it.each([
  ['/grid/shuffle', true, 'F5', true], ['/full/shuffle', true, 'F5', true],
  ['/profile', true, 'F5', false], ['/media-id?sort=shuffle', true, 'F5', false],
  ['/search', true, 'F5', false], ['/grid/shuffle', false, 'F5', false],
  ['/grid/shuffle', true, 'a', false],
])('requires a trusted refresh shortcut on a shuffle feed (%s, trusted=%s, key=%s)', (path, trusted, key, requested) => {
  const listeners: Record<string, (event: unknown) => void> = {};
  const fakeWindow = { addEventListener: (name: string, listener: (event: unknown) => void) => { listeners[name]=listener; } };
  const feed = document.createElement('div'); feed.setAttribute('data-shuffle-feed','seed'); document.body.append(feed);
  try {
    new Function('window','location',SHUFFLE_RELOAD_BEFORE_PAINT)(fakeWindow, new URL(path,'http://localhost'));
    listeners.keydown({ isTrusted: trusted, key, ctrlKey:false, metaKey:false });
    expect(document.cookie.includes(SHUFFLE_RELOAD_REQUEST_COOKIE)).toBe(requested);
  } finally { feed.remove(); }
});

it('reveals the Full feed on Back while a previous Shuffle refresh is still pending', async () => {
  const initialUrl = window.location.href;
  const root = document.documentElement;
  let finish!: (seed: string) => void;
  const rotation = new Promise<string>(resolve => { finish = resolve; });
  jest.mocked(rotateShuffleSeedAction).mockReturnValueOnce(rotation);
  window.history.replaceState(null, '', '/full/shuffle');
  document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=${encodeURIComponent('/full/shuffle')};Path=/`;
  root.setAttribute(SHUFFLE_RELOAD_PENDING, 'full');
  const view = render(<>
    <PageResumeRecovery />
    <main data-page-content><div data-shuffle-feed="old-seed">Media card</div></main>
  </>);
  try {
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(true);
    await act(async () => { window.history.replaceState(null, '', '/full'); });
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
    await act(async () => { finish('fresh-seed'); });
    expect(view.getByText('Media card')).toBeTruthy();
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
  } finally {
    view.unmount();
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=;Path=/;Max-Age=0`;
    window.history.replaceState(null, '', initialUrl);
  }
});

it('ignores an outstanding reload ticket on a Back or Forward document navigation', () => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type: 'back_forward' }],
  });
  const root = document.documentElement;
  const initialUrl = window.location.href;
  window.history.replaceState(null, '', '/full/shuffle');
  document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=${encodeURIComponent('/full/shuffle')};Path=/`;
  const reload = jest.fn();
  jest.mocked(rotateShuffleSeedAction).mockClear();
  try {
    runBeforePaint('/full/shuffle');
    const view = render(<PageResumeRecovery />);
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
    expect(rotateShuffleSeedAction).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=;Path=/;Max-Age=0`;
    window.history.replaceState(null, '', initialUrl);
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
  }
});

it('drops stale repaint work when the page hides again or unmounts', () => {
  jest.useFakeTimers();
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const animate = jest.fn(() => ({ finished: Promise.resolve(), cancel: jest.fn() }));
  const bodyAnimate = Object.getOwnPropertyDescriptor(document.body, 'animate');
  Object.defineProperty(document.body, 'animate', { value: animate, configurable: true });

  const view = render(<>
    <PageResumeRecovery />
    <main data-page-content><div>Grid</div></main>
  </>);
  const main = view.container.querySelector('main')!;
  main.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  try {
    fireEvent(document, new Event('resume'));
    act(() => {
      jest.advanceTimersByTime(120);
      jest.advanceTimersToNextFrame();
    });
    expect(animate).not.toHaveBeenCalled();

    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    act(() => jest.advanceTimersToNextFrame());
    expect(animate).not.toHaveBeenCalled();

    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(200));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();

    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(120));
    view.unmount();
    act(() => jest.advanceTimersByTime(200));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    visibility.mockRestore();
    if (bodyAnimate) { Object.defineProperty(document.body, 'animate', bodyAnimate); }
    else { Reflect.deleteProperty(document.body, 'animate'); }
    jest.useRealTimers();
  }
});

it.each(['Back already changed the entry', 'Back is still in flight'])(
  'does not run a delayed resume reload when %s', async scenario => {
    jest.useFakeTimers();
    mockRefresh.mockClear();
    jest.mocked(reloadPreservingShuffle).mockClear();
    const initialUrl = window.location.href;
    const view = render(<><PageResumeRecovery /><main data-page-content /></>);
    try {
      fireEvent(document, new Event('resume'));
      act(() => jest.advanceTimersByTime(200));
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      if (scenario === 'Back already changed the entry') {
        window.history.replaceState(null, '', '/back-destination');
      } else {
        announceMediaNavigationStart();
      }
      act(() => jest.advanceTimersByTime(1_600));
      expect(reloadPreservingShuffle).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      window.history.replaceState(null, '', initialUrl);
      jest.useRealTimers();
    }
  },
);

it('keeps resume recovery soft after traversing browser history', () => {
  jest.useFakeTimers();
  mockRefresh.mockClear();
  jest.mocked(reloadPreservingShuffle).mockClear();
  const view = render(<><PageResumeRecovery /><main data-page-content /></>);
  try {
    fireEvent(window, new PopStateEvent('popstate'));
    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(2_000));
    expect(mockRefresh).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(4_000));
    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(2_000));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(reloadPreservingShuffle).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('keeps resume recovery soft when native Back exists but its URL list is unavailable', () => {
  const previous = Object.getOwnPropertyDescriptor(window, 'navigation');
  Object.defineProperty(window, 'navigation', { configurable: true, value: {
    canGoBack: true, currentEntry: { key: 'restored-native-entry', index: -1 }, entries: () => [],
  } });
  jest.useFakeTimers();
  mockRefresh.mockClear();
  jest.mocked(reloadPreservingShuffle).mockClear();
  const view = render(<><PageResumeRecovery /><main data-page-content /></>);
  try {
    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(200));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(1600));
    expect(reloadPreservingShuffle).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    if (previous) Object.defineProperty(window, 'navigation', previous);
    else Reflect.deleteProperty(window, 'navigation');
    jest.useRealTimers();
  }
});
