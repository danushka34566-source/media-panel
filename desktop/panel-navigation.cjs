// This only recognizes the existing web handoff entry point. A switch still
// requires a fresh dashboard directory lookup and the normal native exchange.
function panelSwitchRequest(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname === '/api/v1/web/start' && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}
module.exports = { panelSwitchRequest };
