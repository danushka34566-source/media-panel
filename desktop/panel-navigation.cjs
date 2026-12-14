// Keep the existing entry point compatible with already installed clients.
function panelSwitchRequest(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname === '/api/v1/web/start' && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}

async function panelSessionState(panelSession, origin, timeout = 12000) {
  const response = await panelSession.fetch(new URL('/api/auth/state',origin).href, {
    credentials: 'include', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout),
  });
  if (response.status === 401) return { nextPath: '/sign-in', reusedSession: false };
  if (!response.ok) throw new Error('The panel could not verify its session. Please try again.');
  const data = await response.json();
  if (data === null) return { nextPath: '/sign-in', reusedSession: false };
  if (!data?.user?.id || typeof data.user.id !== 'string' || data.user.status !== 'active' ||
      typeof data.user.twoFactorPending !== 'boolean') throw new Error('The panel returned an invalid session.');
  return data.user.twoFactorPending ? { nextPath: '/verify-login', reusedSession: false }
    : { nextPath: '/', reusedSession: true, accountId: data.user.id };
}

async function switchablePanel(source, destination, timeout = 12000) {
  const response = await source.session.fetch(new URL('/api/v1/web/panels?includePanels=1',source.origin).href, {
    credentials: 'include', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to the current panel before switching.' : 'The panel directory is temporarily unavailable.');
  const data = await response.json();
  if (!data || data.status !== 'ready' || !Array.isArray(data.panels) || data.panels.length > 1000) throw new Error('The panel directory is unavailable.');
  const target = data.panels.find(panel => panel && panel.origin === destination && !panel.current);
  const url = target && URL.parse(target.origin);
  if (!target || !url || url.protocol !== 'https:' || url.username || url.password ||
      url.origin !== target.origin || url.href !== target.origin+'/' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target.id) ||
      typeof target.name !== 'string' || !target.name || target.name.length > 200 ||
      !['user','admin','superadmin'].includes(target.role)) throw new Error('This panel is no longer linked to the current account.');
  return { id: target.id, name: target.name, origin: target.origin, role: target.role, requiresLink: false };
}

module.exports = { panelSwitchRequest, panelSessionState, switchablePanel };
