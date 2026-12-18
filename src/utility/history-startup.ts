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
      return original(state, title, url);
    };
  }
  window.addEventListener('popstate', () => {
    if (!status.ready || status.recovering) recover();
  }, true);
  window.addEventListener('pageshow', event => {
    if (event.persisted && (!status.ready || status.recovering)) recover(true);
  }, true);
  // A traversal can even precede this inline script. Navigation timing keeps
  // the document request URL; ignore redirects and hash-only changes.
  const navigation = performance.getEntriesByType?.('navigation')[0];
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
