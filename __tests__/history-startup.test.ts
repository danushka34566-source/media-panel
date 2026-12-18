import { HISTORY_STARTUP_SCRIPT } from '@/utility/history-startup';

function documentLoad(path = '/current', requested = path, redirects = 0) {
  const location = { href: `https://panel.test${path}`, reload: jest.fn() };
  const history = { pushState: jest.fn(), replaceState: jest.fn() };
  const root = { style: { visibility: '' } };
  const listeners: Record<string, (event?: { persisted: boolean }) => void> = {};
  const surface = {
    __mediaPanelHistoryStartup: undefined as undefined | { ready: boolean; recovering: boolean },
    addEventListener: (name: string, listener: (event?: { persisted: boolean }) => void) => { listeners[name] = listener; },
  };
  const originalPush = history.pushState, originalReplace = history.replaceState;
  new Function('window','document','history','location','performance',HISTORY_STARTUP_SCRIPT)(
    surface, { documentElement: root }, history, location,
    { getEntriesByType: () => [{ name: `https://panel.test${requested}`, redirectCount: redirects }] },
  );
  return { surface, location, history, root, originalPush, originalReplace,
    traverse: (path: string) => { location.href = `https://panel.test${path}`; listeners.popstate(); },
    restore: () => listeners.pageshow({ persisted: true }) };
}

it('loads the actual traversal target before hydration without adding history entries', () => {
  const page = documentLoad(); page.traverse('/previous?sort=shuffle');
  expect(page.location.href).toBe('https://panel.test/previous?sort=shuffle');
  expect(page.location.reload).toHaveBeenCalledTimes(1);
  expect(page.root.style.visibility).toBe('hidden');
  expect(page.originalPush).not.toHaveBeenCalled();
  expect(page.originalReplace).not.toHaveBeenCalled();
  // A stale hydration commit must not clobber either the URL or its state.
  page.history.replaceState({ stale: true }, '', '/current');
  page.history.pushState({ stale: true }, '', '/current');
  page.history.replaceState({ stale: true }, '', page.location.href);
  expect(page.originalPush).not.toHaveBeenCalled();
  expect(page.originalReplace).not.toHaveBeenCalled();
});
it('retains ordinary push/replace and Back/Forward behavior after hydration', () => {
  const page = documentLoad(); page.surface.__mediaPanelHistoryStartup!.ready = true;
  page.history.pushState({ framework: true }, '', '/next');
  expect(page.originalPush).toHaveBeenCalledWith({ framework: true }, '', '/next');
  page.traverse('/previous'); expect(page.location.reload).not.toHaveBeenCalled();
});
it('does not turn hash-only traversal into a reload', () => {
  const page = documentLoad('/current?sort=shuffle#second');
  page.traverse('/current?sort=shuffle#first');
  expect(page.location.reload).not.toHaveBeenCalled();
});
it('follows another Back during recovery even when distinct entries share a URL', () => {
  const page = documentLoad(); page.traverse('/previous'); page.traverse('/previous');
  expect(page.location.reload).toHaveBeenCalledTimes(2);
  page.surface.__mediaPanelHistoryStartup!.ready = true;
  page.traverse('/earlier');
  expect(page.location.href).toBe('https://panel.test/earlier');
  expect(page.location.reload).toHaveBeenCalledTimes(3);
});
it('repairs a traversal which preceded the inline script itself', () => {
  const page = documentLoad('/previous','/current');
  expect(page.location.reload).toHaveBeenCalledTimes(1);
});
it('does not mistake a legitimate server redirect for a missed traversal', () => {
  const page = documentLoad('/sign-in','/private',1);
  expect(page.location.reload).not.toHaveBeenCalled();
  expect(page.root.style.visibility).toBe('');
});
it('recovers an unhydrated document restored from BFCache without touching a hydrated document', () => {
  const page = documentLoad(); page.restore();
  expect(page.location.reload).toHaveBeenCalledTimes(1);
  const hydrated = documentLoad(); hydrated.surface.__mediaPanelHistoryStartup!.ready = true;
  hydrated.restore(); expect(hydrated.location.reload).not.toHaveBeenCalled();
});
