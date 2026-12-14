const installed = new WeakSet();

// Electron cancels discoverable assertions without this listener, including
// virtual authenticators and some roaming authenticators on Windows.
function installPasskeySelector(session, { getContext, chooseAccount }) {
  if (installed.has(session)) return;
  installed.add(session);
  session.on('select-webauthn-account', (_event, details, callback) => {
    void (async () => {
      let selected;
      try {
        const context = getContext(details);
        const frame = details.frame;
        const address = frame?.url;
        if (!context || !address || new URL(address).origin !== context.origin ||
            new URL(context.origin).hostname !== details.relyingPartyId) return;
        const accounts = details.accounts.filter(account =>
          typeof account.credentialId === 'string' && account.credentialId.length > 0);
        if (!accounts.length) return;
        const credential = accounts.length === 1
          ? accounts[0].credentialId
          : await chooseAccount(context, accounts);
        // Switching panels, locking the app or navigating cancels a pending
        // choice. An account identifier can only come from Electron's list.
        const current = getContext(details);
        if (current?.origin === context.origin && current.window === context.window &&
            details.frame === frame && frame.url === address &&
            accounts.some(account => account.credentialId === credential)) selected = credential;
      } catch { /* Cancellation must settle the native request too. */ }
      finally {
        try { callback(selected); } catch { /* The requesting frame may have closed. */ }
      }
    })();
  });
}

module.exports = { installPasskeySelector };
