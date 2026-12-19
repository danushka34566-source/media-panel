type HistoryStartup = {
  ready: boolean;
  recovering: boolean;
  target?: string;
};
type StartupWindow = Window & {
  __mediaPanelHistoryStartup?: HistoryStartup;
  __mediaPanelHistoryReady?: boolean;
};

// Safari can traverse a reloading document before the client router has a
// popstate listener. Run during HTML parsing, independently of the JS chunks.
export const HISTORY_STARTUP_SCRIPT = `(() => {
  if (window.__mediaPanelHistoryStartup) return;
  const status = window.__mediaPanelHistoryStartup = {
    ready: !!window.__mediaPanelHistoryReady, recovering: false
  };
  const activation = new URL(location.href);
  const sameRoute = (a, b) => a.origin === b.origin &&
    a.pathname === b.pathname && a.search === b.search;
  const navigation = performance.getEntriesByType?.('navigation')[0];
  let lastUrl = activation.href;
  // Safari can discard earlier entries' state when restoring a tab. Keep only
  // the small identity/predecessor fields, never Next's tree or media payloads.
  const storageKey = 'media-panel:history-entry-metadata:v1';
  let saved = { entries: [], active: undefined, length: 0 };
  const validKey = key => typeof key === 'string' && key.length > 0 && key.length <= 128;
  const validUrl = url => {
    if (typeof url !== 'string' || url.length > 8192) return false;
    try {
      const parsed = new URL(url);
      return parsed.origin === activation.origin &&
        !/^\\/(?:api|sign-in|sign-up|verify-login|verify-email|password-reset|setup)(?:\\/|$)/.test(parsed.pathname) &&
        !Array.from(parsed.searchParams.keys()).some(key => /token|secret|password|credential|^code$/i.test(key));
    } catch { return false; }
  };
  const readSavedEntries = () => {
    saved = { entries: [], active: undefined, length: 0 };
    try {
      const value = JSON.parse(window.sessionStorage.getItem(storageKey));
      if (value?.version === 1 && Array.isArray(value.entries)) {
        saved = { active: value.active, length: value.length, entries: value.entries
          .filter(entry => entry && validKey(entry.key) && validUrl(entry.url)).slice(-256) };
      }
    } catch { /* Storage can be blocked or a previous checkpoint can be corrupt. */ }
  };
  readSavedEntries();
  const findEntry = key => validKey(key) ? saved.entries.find(entry => entry.key === key) : undefined;
  const originalReplace = history.replaceState.bind(history);
  const applyEntry = entry => {
    const previous = findEntry(entry.previousKey);
    try {
      originalReplace({ ...history.state,
        mediaPanelEntryKey: entry.key,
        mediaPanelHasPreviousEntry: entry.hasPrevious === true ? true : undefined,
        mediaPanelPreviousEntryKey: validKey(entry.previousKey) ? entry.previousKey : undefined,
        mediaPanelPreviousUrl: previous?.url ?? (validUrl(entry.previousUrl) ? entry.previousUrl : undefined)
      }, '', location.href);
    } catch { /* A browser refusing metadata repair must still get route recovery. */ }
  };
  const rememberEntry = () => {
    const state = history.state;
    if (!validKey(state?.mediaPanelEntryKey)) return;
    if (!validUrl(location.href)) {
      saved.active = undefined;
      try { window.sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, ...saved })); } catch {}
      return;
    }
    const previousActive = findEntry(saved.active);
    const existing = findEntry(state.mediaPanelEntryKey);
    const hasSource = validKey(state.mediaPanelPreviousEntryKey) || validUrl(state.mediaPanelPreviousUrl);
    const entry = {
      key: state.mediaPanelEntryKey, url: location.href,
      previousKey: validKey(state.mediaPanelPreviousEntryKey) ? state.mediaPanelPreviousEntryKey :
        !hasSource ? existing?.previousKey : undefined,
      previousUrl: validUrl(state.mediaPanelPreviousUrl) ? state.mediaPanelPreviousUrl :
        !hasSource ? existing?.previousUrl : undefined,
      hasPrevious: state.mediaPanelHasPreviousEntry === true || (!hasSource && existing?.hasPrevious === true),
      nextKey: existing?.nextKey
    };
    if (previousActive && previousActive.key !== entry.key) {
      if (entry.previousKey === previousActive.key) previousActive.nextKey = entry.key;
      else if (previousActive.previousKey === entry.key) entry.nextKey = previousActive.key;
    }
    saved.entries = saved.entries.filter(item => item.key !== entry.key).concat(entry).slice(-256);
    saved.active = entry.key;
    saved.length = history.length;
    try { window.sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, ...saved })); } catch {}
  };
  const restoreKnownEntry = () => {
    const state = history.state;
    if (!validKey(state?.mediaPanelEntryKey)) return false;
    const entry = findEntry(state.mediaPanelEntryKey);
    if (entry?.url === location.href) {
      const previousUrl = findEntry(entry.previousKey)?.url ?? entry.previousUrl;
      const hasKey = validKey(state.mediaPanelPreviousEntryKey);
      const hasUrl = validUrl(state.mediaPanelPreviousUrl);
      // Keep surviving native fields authoritative. An entry identity alone
      // must not cause the checkpoint's predecessor to be overwritten/lost.
      if ((!hasKey || state.mediaPanelPreviousEntryKey === entry.previousKey) &&
          (!hasUrl || state.mediaPanelPreviousUrl === previousUrl) &&
          ((!hasKey && validKey(entry.previousKey)) || (!hasUrl && validUrl(previousUrl)) ||
            (state.mediaPanelHasPreviousEntry !== true && entry.hasPrevious === true))) applyEntry(entry);
    }
    return true;
  };
  const restoreDocumentEntry = () => {
    if (restoreKnownEntry() || history.state?.mediaPanelHasPreviousEntry === true) return;
    if (saved.length !== history.length || navigation?.redirectCount !== 0) return;
    let entry = findEntry(saved.active);
    // A dead/evicted document cannot checkpoint a traversal. The browser can
    // load an older entry directly, without running the old popstate handler.
    if (navigation?.type === 'back_forward') {
      const candidates = saved.entries.filter(item => item.url === location.href);
      if (candidates.length > 1) {
        // Their identities/destinations differ, but all candidates can agree
        // that native Back exists. Keep only that fact on the selected entry.
        if (candidates.every(item => validKey(item.previousKey) || validUrl(item.previousUrl) || item.hasPrevious === true)) {
          try { originalReplace({ ...history.state, mediaPanelHasPreviousEntry: true }, '', location.href); } catch {}
        }
        return;
      }
      entry = candidates.length === 1 ? candidates[0] : undefined;
    }
    if (!entry || entry.url !== location.href) return;
    // A cloned tab or external entry must not inherit another entry's identity.
    let localReferrer = false;
    try { localReferrer = new URL(document.referrer).origin === activation.origin; } catch {}
    if (navigation.type !== 'reload' && navigation.type !== 'back_forward' && !localReferrer) {
      // Some restored Safari tabs report an ordinary navigation. When the
      // retained tab checkpoint and stack length agree, preserve only the
      // fact that Back exists; never transplant an unconfirmed entry/URL.
      const candidates = saved.entries.filter(item => item.url === location.href);
      if (!document.referrer && history.length > 1 && candidates.length && candidates.every(item =>
        validUrl(findEntry(item.previousKey)?.url) || validUrl(item.previousUrl) || item.hasPrevious === true)) {
        try { originalReplace({ ...history.state, mediaPanelHasPreviousEntry: true }, '', location.href); } catch {}
      }
      return;
    }
    applyEntry(entry);
  };
  const restoreTraversedEntry = () => {
    if (restoreKnownEntry() || history.state?.mediaPanelHasPreviousEntry === true) return;
    const active = findEntry(saved.active);
    if (!active) return;
    // Resolve only an actual adjacent entry recorded by the browser. Repeated
    // URLs or a pruned forward branch must never create an inferred trail.
    const candidates = [findEntry(active.previousKey), findEntry(active.nextKey)]
      .filter(entry => entry?.url === location.href);
    if (candidates.length === 1) applyEntry(candidates[0]);
  };
  restoreDocumentEntry();
  rememberEntry();
  const usableRouterState = state => state?.__NA && Array.isArray(state.__PRIVATE_NEXTJS_INTERNALS_TREE?.tree);
  const recover = (force = false) => {
    const current = new URL(location.href);
    if (current.origin !== activation.origin ||
        (!force && !status.recovering && sameRoute(current, activation))) return;
    // Different history entries can share a URL. Each traversal must follow
    // the entry the browser selected, even when a pending reload had that URL.
    status.recovering = true;
    status.target = current.href;
    document.documentElement.style.visibility = 'hidden';
    // Reload the entry the browser already traversed to, including hash URLs.
    // No push, synthetic Back entry, or inferred history is created.
    location.reload();
  };
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name].bind(history);
    history[name] = (state, title, url) => {
      // An old hydration commit must not overwrite the traversed-to entry or
      // push its stale URL while the corrected document is being requested.
      if (status.recovering) return;
      const result = original(state, title, url);
      lastUrl = location.href;
      rememberEntry();
      return result;
    };
  }
  window.addEventListener('popstate', event => {
    const routeChanged = !sameRoute(new URL(location.href), new URL(lastUrl));
    lastUrl = location.href;
    restoreTraversedEntry();
    rememberEntry();
    // The installed router ignores null state. An evicted/incompatible entry
    // must load its selected URL instead of leaving the prior media mounted.
    const state = event.state;
    if (routeChanged && !usableRouterState(state)) {
      event.stopImmediatePropagation();
      recover(true);
      return;
    }
    if (!status.ready || status.recovering) recover();
  }, true);
  window.addEventListener('pagehide', rememberEntry, true);
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      // A frozen document's in-memory checkpoint can predate later visits in
      // the same tab. Read the latest selection before resolving its entry.
      readSavedEntries();
      restoreTraversedEntry();
    }
    restoreDocumentEntry();
    rememberEntry();
    if (event.persisted && (!status.ready || status.recovering || !usableRouterState(history.state))) recover(true);
  }, true);
  // A traversal can even precede this inline script. Navigation timing keeps
  // the document request URL; ignore redirects and hash-only changes.
  if (!status.ready && navigation?.name && navigation.redirectCount === 0) {
    try {
      const requested = new URL(navigation.name);
      if (requested.origin === activation.origin && !sameRoute(requested, activation)) {
        status.recovering = true;
        status.target = activation.href;
        document.documentElement.style.visibility = 'hidden';
        location.reload();
      }
    } catch { /* No usable document timing; the popstate guard still applies. */ }
  }
})();`;

export function markHistoryReady() {
  const surface = window as StartupWindow;
  surface.__mediaPanelHistoryReady = true;
  if (surface.__mediaPanelHistoryStartup)
    surface.__mediaPanelHistoryStartup.ready = true;
}
