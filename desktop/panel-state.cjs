const excluded = /^\/(?:api|sign-in|sign-up|verify-login|verify-email|setup|password-reset|reset-password|sign-out)(?:\/|$)/i;

function panelPosition(input, origin) {
  if (!input || typeof input.path !== 'string' || input.path.length > 4096 ||
      !input.path.startsWith('/') || input.path.startsWith('//') || /[\\\x00-\x1f]/.test(input.path)) return;
  try {
    const url = new URL(input.path, origin);
    const decoded = decodeURIComponent(url.pathname);
    if (url.origin !== origin || excluded.test(decoded) || /[\\\x00-\x1f]/.test(decoded)) return;
    const x = Number(input.x), y = Number(input.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 10_000_000 || y > 10_000_000) return;
    return { path: url.pathname + url.search + url.hash, x: Math.round(x), y: Math.round(y) };
  } catch { return; }
}

function restoredPosition(saved, entry, handoff) {
  if (handoff.nextPath !== '/' || handoff.reusedSession !== true ||
      typeof handoff.accountId !== 'string' || saved?.accountId !== handoff.accountId ||
      saved.id !== entry.id || saved.origin !== entry.origin) return;
  return panelPosition(saved.position, entry.origin);
}

module.exports = { panelPosition, restoredPosition };
