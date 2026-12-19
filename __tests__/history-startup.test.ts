import { HISTORY_STARTUP_SCRIPT } from '@/utility/history-startup';

it('retains only Back availability when a reopened tab is reported as a fresh navigation', () => {
  const prior = documentLoad('/start', '/start', 0, { state: { mediaPanelEntryKey: 'one' }, length: 1 });
  prior.history.pushState({ mediaPanelEntryKey: 'two', mediaPanelPreviousEntryKey: 'one',
    mediaPanelPreviousUrl: 'https://panel.test/start' }, '', '/current');
  prior.hide();
  const restored = documentLoad('/current', '/current', 0, { storage: prior.storage,
    state: { frameworkField: true }, length: 2, type: 'navigate', referrer: '' });
  expect(restored.history.state).toEqual({ frameworkField: true, mediaPanelHasPreviousEntry: true });
  expect(restored.history.length).toBe(2);
  expect(restored.originalPush).not.toHaveBeenCalled();
  const freshTab = documentLoad('/current', '/current', 0, { storage: prior.storage,
    length: 1, type: 'navigate', referrer: '' });
  expect(freshTab.history.state?.mediaPanelHasPreviousEntry).not.toBe(true);
});

it('does not infer Back from an ambiguous reopened URL that also matched the first entry', () => {
  const prior = documentLoad('/current', '/current', 0, { state: { mediaPanelEntryKey: 'one' }, length: 1 });
  prior.history.pushState({ mediaPanelEntryKey: 'two', mediaPanelPreviousEntryKey: 'one',
    mediaPanelPreviousUrl: 'https://panel.test/current' }, '', '/current');
  const restored = documentLoad('/current', '/current', 0, { storage: prior.storage,
    length: 2, type: 'navigate', referrer: '' });
  expect(restored.history.state?.mediaPanelHasPreviousEntry).not.toBe(true);
});

it('does not revive an authentication-only predecessor when a tab reopens', () => {
  const prior = documentLoad('/sign-in', '/sign-in', 0, { state: { mediaPanelEntryKey: 'auth' }, length: 1 });
  prior.history.pushState({ mediaPanelEntryKey: 'current', mediaPanelPreviousEntryKey: 'auth',
    mediaPanelPreviousUrl: 'https://panel.test/sign-in' }, '', '/current');
  const restored = documentLoad('/current', '/current', 0, { storage: prior.storage,
    length: 2, type: 'navigate', referrer: '' });
  expect(restored.history.state?.mediaPanelHasPreviousEntry).not.toBe(true);
});

type EntryState = Record<string, unknown> | null;

function documentLoad(path = '/current', requested = path, redirects = 0, options: {
  state?: EntryState;
  storage?: Map<string, string>;
  length?: number;
  type?: string;
  referrer?: string;
  storageBlocked?: boolean;
} = {}) {
  const location = { href: `https://panel.test${path}`, reload: jest.fn() };
  const history = {
    state: options.state ?? null as EntryState,
    length: options.length ?? 4,
    pushState: jest.fn((state: EntryState, _title: string, url?: string | URL | null) => {
      history.state = state;
      history.length++;
      if (url) location.href = new URL(url, location.href).href;
    }),
    replaceState: jest.fn((state: EntryState, _title: string, url?: string | URL | null) => {
      history.state = state;
      if (url) location.href = new URL(url, location.href).href;
    }),
  };
  const storage = options.storage ?? new Map<string, string>();
  const root = { style: { visibility: '' } };
  type HistoryEvent = { persisted?: boolean; state?: EntryState; stopImmediatePropagation?: jest.Mock };
  const listeners: Record<string, (event: HistoryEvent) => void> = {};
  const surface = {
    __mediaPanelHistoryStartup: undefined as undefined | { ready: boolean; recovering: boolean },
    sessionStorage: {
      getItem: (key: string) => {
        if (options.storageBlocked) throw new Error('Storage is blocked');
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (options.storageBlocked) throw new Error('Storage is blocked');
        storage.set(key, value);
      },
    },
    addEventListener: (name: string, listener: (event: HistoryEvent) => void) => { listeners[name] = listener; },
  };
  const originalPush = history.pushState, originalReplace = history.replaceState;
  new Function('window','document','history','location','performance',HISTORY_STARTUP_SCRIPT)(
    surface, { documentElement: root, referrer: options.referrer ?? 'https://panel.test/source' }, history, location,
    { getEntriesByType: () => [{
      name: `https://panel.test${requested}`, redirectCount: redirects, type: options.type ?? 'navigate',
    }] },
  );
  return { surface, location, history, root, storage, originalPush, originalReplace,
    traverse: (path: string, state = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] } } as EntryState) => {
      location.href = `https://panel.test${path}`;
      history.state = state;
      const event = { state, stopImmediatePropagation: jest.fn() };
      listeners.popstate(event);
      return event;
    },
    restore: () => listeners.pageshow({ persisted: true }),
    hide: () => listeners.pagehide({}) };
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
  const hydrated = documentLoad('/current', undefined, 0, {
    state: { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] } },
  });
  hydrated.surface.__mediaPanelHistoryStartup!.ready = true;
  hydrated.restore(); expect(hydrated.location.reload).not.toHaveBeenCalled();
});

const entry = (key: string, previousUrl?: string, previousKey?: string) => ({
  __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [], payload: 'private-router-payload' },
  mediaPanelEntryKey: key,
  mediaPanelPreviousUrl: previousUrl && `https://panel.test${previousUrl}`,
  mediaPanelPreviousEntryKey: previousKey,
});

function mediaTrail() {
  const page = documentLoad('/grid/shuffle', undefined, 0, { state: entry('feed') });
  page.surface.__mediaPanelHistoryStartup!.ready = true;
  page.history.pushState(entry('one', '/grid/shuffle', 'feed'), '', '/one?sort=shuffle');
  page.history.pushState(entry('two', '/one?sort=shuffle', 'one'), '', '/two?sort=shuffle');
  return page;
}

it('reloads a restored Safari entry with null state and retains its actual predecessor', () => {
  const page = mediaTrail();
  const length = page.history.length;
  const event = page.traverse('/one?sort=shuffle', null);
  expect(page.location.reload).toHaveBeenCalledTimes(1);
  expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
  expect(page.history.state).toMatchObject({
    mediaPanelEntryKey: 'one', mediaPanelPreviousUrl: 'https://panel.test/grid/shuffle',
    mediaPanelPreviousEntryKey: 'feed',
  });
  expect(page.history.state).not.toHaveProperty('__NA');
  expect(page.history.length).toBe(length);
  // The corrective reload must keep Back available after a new document loads.
  const reloaded = documentLoad('/one?sort=shuffle', undefined, 0, {
    state: page.history.state, storage: page.storage, length, type: 'reload',
  });
  expect(reloaded.history.state?.mediaPanelPreviousEntryKey).toBe('feed');
});

it('retains forward-entry identity when Safari also loses its state', () => {
  const page = mediaTrail();
  page.traverse('/one?sort=shuffle', entry('one', '/grid/shuffle', 'feed'));
  page.traverse('/two?sort=shuffle', null);
  expect(page.history.state?.mediaPanelEntryKey).toBe('two');
  expect(page.history.state?.mediaPanelPreviousEntryKey).toBe('one');
  expect(page.location.reload).toHaveBeenCalledTimes(1);
});

it('restores only app metadata when a discarded document loses its current state', () => {
  const page = mediaTrail();
  const resumed = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
    state: { freshFrameworkField: true },
  });
  expect(resumed.history.state).toEqual({
    freshFrameworkField: true, mediaPanelEntryKey: 'two',
    mediaPanelHasPreviousEntry: undefined,
    mediaPanelPreviousEntryKey: 'one', mediaPanelPreviousUrl: 'https://panel.test/one?sort=shuffle',
  });
  expect(resumed.originalPush).not.toHaveBeenCalled();
  expect(resumed.location.reload).not.toHaveBeenCalled();
  expect([...page.storage.values()].join('')).not.toContain('private-router-payload');
});

it.each([
  { length: 1 }, { path: '/different' }, { referrer: 'https://external.test/' }, { redirects: 1 },
])('does not attach an old entry to a new or redirected document: %j', change => {
  const page = mediaTrail();
  const loaded = documentLoad(change.path ?? '/two?sort=shuffle', undefined, change.redirects ?? 0, {
    storage: page.storage, length: page.history.length, ...change,
  });
  expect(loaded.history.state).toBeNull();
  expect(loaded.originalReplace).not.toHaveBeenCalled();
});

it('keeps the selected native entry authoritative over a stored checkpoint', () => {
  const page = mediaTrail();
  const loaded = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, state: entry('distinct', '/different', 'other'),
  });
  expect(loaded.history.state?.mediaPanelEntryKey).toBe('distinct');
});

it('repairs missing predecessor fields when a restored entry keeps only its identity', () => {
  const page = mediaTrail();
  const loaded = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
    state: { freshFrameworkField: true, mediaPanelEntryKey: 'two' },
  });
  expect(loaded.history.state).toMatchObject({
    freshFrameworkField: true, mediaPanelEntryKey: 'two',
    mediaPanelPreviousEntryKey: 'one', mediaPanelPreviousUrl: 'https://panel.test/one?sort=shuffle',
  });
  expect(loaded.originalPush).not.toHaveBeenCalled();
});

it('restores a browser-selected older entry when the dead document missed the traversal', () => {
  const page = mediaTrail();
  const loaded = documentLoad('/one?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'back_forward',
    state: { freshFrameworkField: true }, referrer: '',
  });
  expect(loaded.history.state).toMatchObject({
    freshFrameworkField: true, mediaPanelEntryKey: 'one',
    mediaPanelPreviousEntryKey: 'feed', mediaPanelPreviousUrl: 'https://panel.test/grid/shuffle',
  });
  expect(loaded.originalPush).not.toHaveBeenCalled();
});

it('does not guess between repeated URLs when a dead document missed the traversal', () => {
  const page = mediaTrail();
  page.history.pushState(entry('repeat', '/two?sort=shuffle', 'two'), '', '/one?sort=shuffle');
  page.history.pushState(entry('tip', '/one?sort=shuffle', 'repeat'), '', '/tip');
  const loaded = documentLoad('/one?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'back_forward', state: {},
  });
  expect(loaded.history.state).not.toHaveProperty('mediaPanelEntryKey');
  expect(loaded.history.state?.mediaPanelHasPreviousEntry).toBe(true);
  loaded.restore();
  expect(loaded.history.state).not.toHaveProperty('mediaPanelEntryKey');
  expect(loaded.history.state?.mediaPanelHasPreviousEntry).toBe(true);
});

it('does not infer Back when a repeated URL could be the original first entry', () => {
  const page = mediaTrail();
  page.history.pushState(entry('repeat-root', '/two?sort=shuffle', 'two'), '', '/grid/shuffle');
  const loaded = documentLoad('/grid/shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'back_forward', state: {},
  });
  expect(loaded.history.state).not.toHaveProperty('mediaPanelEntryKey');
  expect(loaded.history.state?.mediaPanelHasPreviousEntry).not.toBe(true);
});

it('retains confirmed Back availability when its recovered identity survives another reload', () => {
  const page = mediaTrail();
  page.history.replaceState({ mediaPanelEntryKey: 'recovered', mediaPanelHasPreviousEntry: true }, '', '/two?sort=shuffle');
  const loaded = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
    state: { mediaPanelEntryKey: 'recovered' },
  });
  expect(loaded.history.state?.mediaPanelHasPreviousEntry).toBe(true);
  expect(loaded.history.state?.mediaPanelPreviousUrl).toBeUndefined();
});

it('does not overwrite the saved predecessor when pagehide sees partially lost state', () => {
  const page = mediaTrail();
  page.history.state = { mediaPanelEntryKey: 'two' };
  page.hide();
  const loaded = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
    state: { mediaPanelEntryKey: 'two' },
  });
  expect(loaded.history.state?.mediaPanelPreviousUrl).toBe('https://panel.test/one?sort=shuffle');
  expect(loaded.history.state?.mediaPanelPreviousEntryKey).toBe('one');
});

it('preserves a surviving predecessor that conflicts with an older checkpoint', () => {
  const page = mediaTrail();
  const loaded = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
    state: { mediaPanelEntryKey: 'two', mediaPanelPreviousUrl: 'https://panel.test/different' },
  });
  expect(loaded.history.state?.mediaPanelPreviousUrl).toBe('https://panel.test/different');
  expect(loaded.history.state?.mediaPanelPreviousEntryKey).toBeUndefined();
});

it('recovers an incompatible router snapshot after hydration without replaying it', () => {
  const page = mediaTrail();
  const event = page.traverse('/one?sort=shuffle', { ...entry('one', '/grid/shuffle', 'feed'),
    __PRIVATE_NEXTJS_INTERNALS_TREE: ['older-router-format'],
  });
  expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
  expect(page.location.reload).toHaveBeenCalledTimes(1);
});

it('still recovers missing router state when session storage is unavailable', () => {
  const page = documentLoad('/current', undefined, 0, { storageBlocked: true });
  page.surface.__mediaPanelHistoryStartup!.ready = true;
  expect(() => page.traverse('/older', null)).not.toThrow();
  expect(page.location.reload).toHaveBeenCalledTimes(1);
});

it('does not reload a null-state hash traversal on the same rendered route', () => {
  const page = mediaTrail();
  page.traverse('/two?sort=shuffle#section', null);
  expect(page.location.reload).not.toHaveBeenCalled();
});

it('does not recover a discarded forward branch at a repeated URL', () => {
  const page = mediaTrail();
  page.traverse('/one?sort=shuffle', entry('one', '/grid/shuffle', 'feed'));
  page.history.pushState(entry('new-two', '/one?sort=shuffle', 'one'), '', '/two?sort=shuffle');
  page.traverse('/one?sort=shuffle', entry('one', '/grid/shuffle', 'feed'));
  page.traverse('/two?sort=shuffle', null);
  expect(page.history.state?.mediaPanelEntryKey).toBe('new-two');
});

it('uses the updated predecessor URL after a canonical replace', () => {
  const page = mediaTrail();
  page.traverse('/one?sort=shuffle', entry('one', '/grid/shuffle', 'feed'));
  page.history.replaceState(entry('one', '/grid/shuffle', 'feed'), '', '/one?sort=takenAt');
  page.traverse('/two?sort=shuffle', entry('two', '/one?sort=shuffle', 'one'));
  const resumed = documentLoad('/two?sort=shuffle', undefined, 0, {
    storage: page.storage, length: page.history.length, type: 'reload',
  });
  expect(resumed.history.state?.mediaPanelPreviousUrl).toBe('https://panel.test/one?sort=takenAt');
});

it('bounds metadata retention without storing router trees or growing browser history on reload', () => {
  const page = mediaTrail();
  for (let index = 0; index < 300; index++) {
    page.history.pushState(entry(`entry-${index}`, '/two?sort=shuffle', 'two'), '', `/media-${index}`);
  }
  const saved = JSON.parse([...page.storage.values()][0]);
  expect(saved.entries).toHaveLength(256);
  expect(saved.entries.at(-1).key).toBe('entry-299');
  expect([...page.storage.values()].join('')).not.toContain('private-router-payload');
});

it.each(['/password-reset?token=reset-secret', '/verify-login?code=verification-secret',
  '/api/auth/callback?code=provider-secret', '/somewhere?access_token=access-secret',
])('does not persist authentication or credential URLs: %s', path => {
  const page = mediaTrail();
  page.history.pushState(entry('authentication', '/two?sort=shuffle', 'two'), '', path);
  const saved = [...page.storage.values()].join('');
  expect(saved).not.toContain(path);
  expect(saved).not.toContain('-secret');
  expect(JSON.parse([...page.storage.values()][0]).active).toBeUndefined();
});

it('recovers a hydrated BFCache document after Safari drops its router state', () => {
  const page = mediaTrail();
  page.history.state = null;
  page.restore();
  const restored = page.history.state as EntryState;
  expect(restored?.mediaPanelEntryKey).toBe('two');
  expect(restored?.mediaPanelPreviousEntryKey).toBe('one');
  expect(page.location.reload).toHaveBeenCalledTimes(1);
});

it('reads newer tab metadata before restoring an older frozen document', () => {
  const older = mediaTrail();
  const newer = documentLoad('/two?sort=shuffle', undefined, 0, {
    state: older.history.state, storage: older.storage, length: older.history.length,
  });
  newer.surface.__mediaPanelHistoryStartup!.ready = true;
  newer.history.pushState(entry('three', '/two?sort=shuffle', 'two'), '', '/three');
  // BFCache restores the older document without rerunning its inline script.
  older.history.state = null;
  older.history.length = newer.history.length;
  older.restore();
  const restored = older.history.state as EntryState;
  expect(restored?.mediaPanelEntryKey).toBe('two');
  expect(restored?.mediaPanelPreviousEntryKey).toBe('one');
  expect(older.location.reload).toHaveBeenCalledTimes(1);
});
