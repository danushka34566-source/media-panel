const { app, BrowserWindow, Menu, WebContentsView, dialog, ipcMain, nativeTheme, powerMonitor, safeStorage, screen, session, shell } = require('electron');
const { renameSync, writeFileSync } = require('node:fs');
const { readFile, writeFile, rename, rm } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { challenge, opaque, secret, waitForBrowser } = require('./sign-in.cjs');
const { createQueue } = require('./upload-queue.cjs');
const { createUploadActivity } = require('./upload-activity.cjs');
const { panelSwitchRequest, panelSessionState, switchablePanel } = require('./panel-navigation.cjs');
const { panelPosition, restoredPosition } = require('./panel-state.cjs');
const { createAppSettings } = require('./app-settings.cjs');
const { installPasskeySelector } = require('./passkeys.cjs');
const { createLocalPasskeys } = require('./local-passkeys.cjs');
const API = '/api/v1';
const titleBarHeight = 38;
const themes = { system: 'System', light: 'Light', dark: 'Dark' };
const desktopHeaders = { 'x-nileframe-desktop': '1' };

let persisted;
let launcher;
let settingsWindow;
let localPasskeys;
let panelView;
let activePanel;
let signingIn;
let opening;
let directoryRefresh;
let uploadsVisible = false;
let directory = [];
let uploads;
let uploadActivity;
let processor;
let changingProcessor = false;
let appSettings;
let settingsVisible = false;
let quitting = false;
let sessionSave = Promise.resolve();
let workspaceZoom = 0;
let startupDirectory;
let startupBinding;
let positionSave;
const partitions = new Map();
const panelContexts = new Map();
const launchPath = path.join(__dirname, 'launcher.html');
const launchUrl = pathToFileURL(launchPath).href;
const settingsUrl = launchUrl + '?settings=1';
const settingsChannels = new Set(['app:state','app:preferences','app:lock','app:password','app:disable-lock',
  'app:authenticator-start','app:authenticator-confirm','app:authenticator-disable','app:settings-close','app:portfolio',
  'app:pin','app:passkey-add','app:method-remove']);

function dashboardOrigin() {
  const configured = app.isPackaged
    ? require('./package.json').nileframeDashboardOrigin
    : process.env.NILEFRAME_DESKTOP_ORIGIN;
  if (!validOrigin(configured)) throw new Error('Configure the Nileframe dashboard origin.');
  return new URL(configured).origin;
}

function validOrigin(raw) {
  try {
    const url = new URL(raw);
    const development = !app.isPackaged && ['localhost', '127.0.0.1'].includes(url.hostname);
    return (url.protocol === 'https:' || (development && url.protocol === 'http:')) &&
      !url.username && !url.password && url.href === url.origin + '/';
  } catch {
    return false;
  }
}

const sessionFile = () => path.join(app.getPath('userData'), 'directory-session.enc');
const themeFile = () => path.join(app.getPath('userData'), 'appearance');
const windowSizeFile = () => path.join(app.getPath('userData'), 'window-size.json');

function savePreference(file, value) {
  writeFileSync(file + '.tmp', value, 'utf8');
  renameSync(file + '.tmp', file);
}

async function readWindowSize() {
  try {
    const { width, height } = JSON.parse(await readFile(windowSizeFile(), 'utf8'));
    if (Number.isSafeInteger(width) && width >= 320 && Number.isSafeInteger(height) && height >= 360) {
      return { width, height };
    }
  } catch { /* First launch or a changed preference file. */ }
  return {};
}

async function readSession() {
  try {
    if (!appSettings.snapshot().retainSessions) {
      await rm(sessionFile(), { force: true });
      return;
    }
    if (!await safeStorage.isAsyncEncryptionAvailable()) return;
    const { result } = await safeStorage.decryptStringAsync(await readFile(sessionFile()));
    const value = JSON.parse(result);
    if (opaque(value.token) && typeof value.subject === 'string' && value.origin === dashboardOrigin()) {
      persisted = value;
      if (!Number.isFinite(persisted.authenticatedAt)) persisted.authenticatedAt = Date.now();
      for (const entry of persisted.savedPanels ?? []) {
        if (typeof entry.id !== 'string' || !validOrigin(entry.origin)) continue;
        const key = 'persist:nileframe-' + challenge(value.subject + ':' + entry.id + ':' + entry.origin);
        partitions.set(key, { id: entry.id, origin: entry.origin, session: session.fromPartition(key) });
      }
    }
  } catch { /* First run or an expired local key. */ }
}

function saveSession() {
  sessionSave = sessionSave.catch(() => undefined).then(writeSessionState);
  return sessionSave;
}
async function writeSessionState() {
  const current = persisted;
  if (!current) { await rm(sessionFile(), { force: true }); return; }
  if (!appSettings.snapshot().retainSessions) { await rm(sessionFile(), { force: true }); return; }
  if (!await safeStorage.isAsyncEncryptionAvailable()) return;
  const target = sessionFile();
  const temp = target + '.tmp';
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(current));
  if (persisted !== current || !appSettings.snapshot().retainSessions) return;
  await writeFile(temp, encrypted);
  await rename(temp, target);
}

async function directoryRequest(route, { method = 'GET', data, authenticated = true, timeout = 15000 } = {}) {
  const headers = { 'Accept': 'application/json' };
  if (data) headers['Content-Type'] = 'application/json';
  if (authenticated && persisted) headers.Authorization = 'Bearer ' + persisted.token;
  const response = await fetch(new URL(API + route, dashboardOrigin()), {
    method, headers, body: data && JSON.stringify(data), redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
  if (response.status === 204) return;
  const payload = await response.json();
  if (response.status === 401 && authenticated) {
    await disableProcessor();
    uploads?.detach();
    persisted = undefined;
    closePanel();
    await clearPanelSessions();
    await saveSession();
  }
  if (!response.ok) throw new Error(payload.error ?? 'Nileframe request failed.');
  return payload;
}

async function clearPanelSessions(keep = []) {
  for (const record of panelContexts.values()) {
    if (!keep.some(panel => panel.id === record.panel.id && panel.origin === record.panel.origin)) record.view.webContents.close();
  }
  const cleanup = [];
  for (const [key, panel] of partitions) {
    if (keep.some(entry => entry.id === panel.id && entry.origin === panel.origin)) continue;
    partitions.delete(key);
    cleanup.push(panel.session.clearStorageData(), panel.session.clearCache());
  }
  await Promise.allSettled(cleanup);
}

function closePanel({ preserveUploads = false } = {}) {
  uploadsVisible = false;
  if (!panelView) return;
  launcher.contentView.removeChildView(panelView);
  const record = panelContexts.get(panelView.webContents.id);
  if (preserveUploads && record?.browserUploading) panelView.setVisible(false);
  else panelView.webContents.close();
  panelView = undefined;
  activePanel = undefined;
}

function refresh() {
  if (directoryRefresh && directoryRefresh.account === persisted) return directoryRefresh.task;
  const task = refreshDirectory().finally(() => {
    if (directoryRefresh?.task === task) directoryRefresh = undefined;
  });
  directoryRefresh = { account: persisted, task };
  return task;
}

const hasUploadRole = entry => !entry.requiresLink && ['admin', 'superadmin'].includes(entry.role);

async function refreshDirectory() {
  if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
  if (persisted && Date.now() - persisted.authenticatedAt >= appSettings.snapshot().reauthDays * 86400000) {
    await signOut();
    return { signedIn: false, panels: [], reauthRequired: true };
  }
  if (!persisted) {
    directory = [];
    return { signedIn: false, panels: directory };
  }
  const account = persisted;
  try {
    const data = await directoryRequest('/panels');
    if (persisted !== account) return { signedIn: Boolean(persisted), panels: directory };
    const confirmed = data.panels.filter(item => validOrigin(item.origin));
    const uploadPanels = confirmed.filter(hasUploadRole);
    directory = [...confirmed, ...(data.pendingPanels ?? []).filter(item => validOrigin(item.origin))];
    uploads?.reconcile(uploadPanels);
    if (processor && !uploadPanels.some(item => item.id === processor.connection.id &&
        item.origin === processor.connection.origin)) await disableProcessor();
    if (activePanel && !confirmed.some(item => item.id === activePanel.id &&
        item.origin === activePanel.origin)) closePanel();
    await clearPanelSessions(confirmed);
    const startupPanel = account.lastPanelId
      ? confirmed.find(item => item.id === account.lastPanelId)
      : confirmed.length === 1 ? confirmed[0] : undefined;
    return { signedIn: true, panels: directory, startupPanelId: startupPanel?.id };
  } catch (error) {
    if (persisted) throw error;
    return { signedIn: false, panels: directory };
  }
}

async function signIn() {
  if (signingIn) return signingIn;
  signingIn = (async () => {
    const grant = await waitForBrowser(shell.openExternal, dashboardOrigin());
    const data = await directoryRequest('/desktop/session', {
      method: 'POST', data: grant, authenticated: false,
    });
    if (!opaque(data.token) || typeof data.subject !== 'string') throw new Error('Invalid directory session.');
    if (persisted?.subject && persisted.subject !== data.subject) await clearPanelSessions();
    persisted = { ...data, origin: dashboardOrigin(), authenticatedAt: Date.now(), savedPanels: [] };
    await saveSession();
    return refresh();
  })().finally(() => { signingIn = undefined; });
  return signingIn;
}

function layout() {
  if (!panelView || !launcher) return;
  const [width, height] = launcher.getContentSize();
  const top = launcher.isFullScreen() ? 0 : titleBarHeight;
  panelView.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
}

function inside(url, origin) {
  try {
    return new URL(url).origin === origin;
  } catch { return false; }
}

function showPanelsForDashboardLink(url) {
  if (!inside(url, dashboardOrigin())) return false;
  const target = new URL(url);
  if (target.pathname !== '/' || target.searchParams.get('view') !== 'panels') return false;
  if (launcher && !launcher.isDestroyed()) launcher.webContents.send('launcher:command', 'panels');
  return true;
}

async function openingStep(operation, failure) {
  try {
    return await operation();
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof SyntaxError || error instanceof TypeError) {
      throw new Error(failure);
    }
    throw error;
  }
}

async function loadPanelPage(contents, url) {
  const { promise: documentReady, resolve: markDocumentReady } = Promise.withResolvers();
  let panelDocumentCommitted = false;
  const onNavigate = (_event, address, status) => {
    panelDocumentCommitted = status >= 200 && status < 600 && inside(address, url.origin);
  };
  const onDocumentReady = () => {
    if (panelDocumentCommitted) markDocumentReady();
  };
  contents.on('did-navigate', onNavigate);
  contents.on('dom-ready', onDocumentReady);
  let timer;
  try {
    // The DOM can render while posters and other assets are still loading.
    await Promise.race([
      contents.loadURL(url.href),
      documentReady,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('The panel page took too long to load. Try opening it again.')), 120_000);
      }),
    ]);
    if (!panelDocumentCommitted || contents.isDestroyed() || !inside(contents.getURL(), url.origin)) {
      throw new Error('The panel did not open at its configured address.');
    }
  } finally {
    clearTimeout(timer);
    contents.removeListener('did-navigate', onNavigate);
    contents.removeListener('dom-ready', onDocumentReady);
  }
}

async function openPanel(id, { localSession = false } = {}) {
  if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
  if (opening) throw new Error('A panel is already opening.');
  const entry = directory.find(item => item.id === id);
  const account = persisted;
  if (!entry || !account || !validOrigin(entry.origin)) throw new Error('Panel access unavailable.');
  if (entry.requiresLink) {
    await shell.openExternal(new URL('/api/v1/web/start?action=link', entry.origin).href);
    return null;
  }
  opening = true;
  try {
    if (panelView && /^\/admin\/uploads\/[0-9a-f-]{36}$/.test(new URL(panelView.webContents.getURL()).pathname)) {
      const flushed = await Promise.race([
        panelView.webContents.executeJavaScript('window.nileframeUploadDraftFlush ? window.nileframeUploadDraftFlush().catch(() => false) : true'),
        new Promise(resolve => setTimeout(() => resolve(false),16000)),
      ]);
      if (!flushed) throw new Error('Save the upload details before switching panels.');
    }
    const timeout = app.isPackaged ? 45_000 : 90_000;
    const keepSession = appSettings.snapshot().retainSessions;
    const partition = (keepSession ? 'persist:' : '') + 'nileframe-' + challenge(account.subject + ':' + entry.id + ':' + entry.origin);
    const panelSession = session.fromPartition(partition);
    panelSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    panelSession.setPermissionCheckHandler(() => false);
    installPasskeySelector(panelSession, {
      getContext: details => {
        if (appSettings.isLocked() || !launcher || launcher.isDestroyed() ||
            !panelView || panelView.webContents.isDestroyed() ||
            activePanel?.session !== panelSession ||
            details.frame !== panelView.webContents.mainFrame) return;
        return { origin: activePanel.origin, window: launcher };
      },
      chooseAccount: (context, accounts) => new Promise(resolve => {
        const label = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0,128).replaceAll('&','&&');
        Menu.buildFromTemplate([
          { label: `Sign in to ${new URL(context.origin).hostname}`, enabled: false },
          { type: 'separator' },
          ...accounts.map((account, index) => ({
            label: label(account.name || account.displayName || `Account ${index+1}`),
            click: () => resolve(account.credentialId),
          })),
          { type: 'separator' },
          { label: 'Cancel', click: () => resolve() },
        ]).popup({ window: context.window, callback: () => resolve() });
      }),
    });
    partitions.set(partition, { id: entry.id, origin: entry.origin, session: panelSession });
    let handoff;
    if (localSession) {
      handoff = await panelSessionState(panelSession, entry.origin, timeout);
    } else {
      const endpoint = new URL(API + '/desktop/session', entry.origin).href;
      const options = {
        headers: { ...desktopHeaders, 'Content-Type': 'application/json' },
        credentials: 'include', redirect: 'error',
      };
      const warm = startupBinding;
      startupBinding = undefined;
      const { nonce } = await openingStep(async () => {
        if (warm?.account === account && warm.entry.id === entry.id && warm.entry.origin === entry.origin && Date.now() - warm.createdAt < 60000) {
          const ready = await warm.task;
          if (ready) return ready;
        }
        const response = await panelSession.fetch(endpoint, { ...options, signal: AbortSignal.timeout(timeout) });
        const binding = await response.json();
        if (!response.ok || !opaque(binding.nonce)) throw new Error('This panel does not have a compatible connector.');
        return binding;
      }, 'Could not reach the panel to start sign-in. Try again.');
      const verifier = secret();
      const { code } = await openingStep(() => directoryRequest('/desktop/handoffs', {
        method: 'POST', timeout, data: { installationId: id, challenge: challenge(nonce + '.' + verifier) },
      }), 'The dashboard could not authorize the panel connection in time. Try again.');
      if (!opaque(code)) throw new Error('Invalid panel handoff.');
      handoff = await openingStep(async () => {
        const exchange = await panelSession.fetch(endpoint, {
          ...options, method: 'POST', body: JSON.stringify({ code, verifier, reuseSession: keepSession }), signal: AbortSignal.timeout(timeout),
        });
        const payload = await exchange.json();
        if (!exchange.ok || !['/', '/verify-login'].includes(payload.nextPath)) {
          throw new Error(payload.error || 'The panel rejected the connection.');
        }
        return payload;
      }, 'The panel could not finish signing in. Try opening it again.');
    }
    const { nextPath } = handoff;
    const saved = (account.savedPanels ?? []).find(item => item.id === entry.id && item.origin === entry.origin);
    const position = restoredPosition(saved, entry, handoff);
    const cached = [...panelContexts.values()].find(record => record.panel.subject === account.subject &&
      record.panel.id === id && record.panel.origin === entry.origin && !record.view.webContents.isDestroyed());
    if (cached && nextPath === '/' && handoff.reusedSession !== false) {
      const caps = localSession ? { accountId: handoff.accountId }
        : await requestPanel({ ...entry, session: panelSession, subject: account.subject }, '/capabilities');
      if (appSettings.isLocked() || persisted !== account || !directory.some(item => item.id === id && item.origin === entry.origin && !item.requiresLink)) {
        throw new Error('Panel access changed while it was opening.');
      }
      if (caps.accountId === cached.panel.accountId) {
        if (panelView !== cached.view) {
          closePanel({ preserveUploads: true });
          launcher.contentView.addChildView(cached.view);
        }
        clearTimeout(cached.pendingClose);
        cached.panel.role = entry.role;
        panelView = cached.view; activePanel = cached.panel;
        panelView.setVisible(true); layout();
        panelView.webContents.send('panel-session:changed');
        account.lastPanelId = id; await saveSession();
        void connectUploads().then(() => { if (appSettings.snapshot().processorEnabled) return setProcessor(true); }).catch(() => undefined);
        return entry.name;
      }
      cached.view.webContents.close();
    }
    const view = new WebContentsView({
      webPreferences: {
        partition,
        preload: path.join(__dirname, 'panel-preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const contents = view.webContents;
    const contentsId = contents.id;
    let sessionNotification;
    const sessionChanged = (_event, cookie) => {
      if (!/^(?:__Secure-)?(?:authjs|next-auth)\.session-token(?:\.\d+)?$/.test(cookie.name)) return;
      clearTimeout(sessionNotification);
      sessionNotification = setTimeout(() => {
        if (!contents.isDestroyed()) contents.send('panel-session:changed');
      }, 100).unref();
      if (panelView !== view) return;
      activePanel.sessionEpoch = (activePanel.sessionEpoch ?? 0) + 1;
      activePanel.accountId = undefined;
      contents.send('panel-uploads:progress', panelUploadProgress([]));
      void connectUploads().catch(() => undefined);
    };
    panelSession.cookies.on('changed', sessionChanged);
    contents.once('destroyed', () => {
      clearTimeout(sessionNotification);
      panelSession.cookies.removeListener('changed', sessionChanged);
    });
    let switchingPanel = false;
    contents.setZoomMode('isolated');
    contents.setWindowOpenHandler(({ url }) => {
      if (!showPanelsForDashboardLink(url) && (inside(url, entry.origin) || inside(url, dashboardOrigin()))) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });
    for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
      contents.on(event, (request, details) => {
        const url = request.url ?? details;
        if (!inside(url, entry.origin)) {
          request.preventDefault();
          const destination = request.isMainFrame !== false && panelSwitchRequest(url);
          if (destination) {
            if (switchingPanel) return;
            switchingPanel = true;
            const source = activePanel;
            const account = persisted;
            const epoch = source?.sessionEpoch ?? 0;
            if (!source || panelView !== view || source.subject !== account?.subject || appSettings.isLocked()) {
              switchingPanel = false;
              return;
            }
            void switchablePanel(source, destination).then(target => {
              if (panelView !== view || activePanel !== source || persisted !== account ||
                  (source.sessionEpoch ?? 0) !== epoch || appSettings.isLocked()) throw new Error('The current panel session changed. Try switching again.');
              directory = [...directory.filter(item => item.id !== target.id && item.origin !== target.origin), target];
              return openPanel(target.id, { localSession: true });
            }).catch(error => dialog.showErrorBox('Could not switch panel', error.message))
              .finally(() => { switchingPanel = false; });
            return;
          }
          if (request.isMainFrame !== false && !showPanelsForDashboardLink(url) && inside(url, dashboardOrigin())) {
            void shell.openExternal(url);
          }
        }
      });
    }
    try {
      await loadPanelPage(contents, new URL(position?.path ?? nextPath, entry.origin));
      if (launcher.isDestroyed()) throw new Error('The launcher was closed.');
      if (appSettings.isLocked() || persisted !== account || !directory.some(item => item.id === id &&
          item.origin === entry.origin && !item.requiresLink)) {
        throw new Error('Panel access changed while it was opening.');
      }
      closePanel({ preserveUploads: true });
      launcher.contentView.addChildView(view);
      panelView = view;
      activePanel = { ...entry, session: panelSession, subject: account.subject,
        accountId: handoff.reusedSession === true ? handoff.accountId : undefined };
      panelContexts.set(contentsId, { view, panel: activePanel, browserUploading: false });
      contents.once('destroyed', () => {
        clearTimeout(panelContexts.get(contentsId)?.pendingClose);
        panelContexts.delete(contentsId);
      });
      account.savedPanels = [...(account.savedPanels ?? []).filter(item => item.id !== entry.id),
        { ...saved, id: entry.id, origin: entry.origin }];
      const capture = () => { if (!contents.isDestroyed()) contents.send('panel-state:capture'); };
      contents.on('did-navigate-in-page', capture);
      contents.on('did-finish-load', capture);
      if (position) contents.send('panel-state:restore', position);
      else capture();
      layout();
    } catch (error) {
      if (panelView === view) closePanel();
      else if (!contents.isDestroyed()) contents.close();
      throw error;
    }
    account.lastPanelId = id;
    await saveSession().catch(() => undefined);
    void connectUploads().then(() => {
      if (appSettings.snapshot().processorEnabled) return setProcessor(true);
    }).catch(() => undefined);
    return entry.name;
  } finally {
    opening = false;
  }
}

async function signOut() {
  if (signingIn || opening || changingProcessor) throw new Error('Wait for the connection to finish.');
  await disableProcessor();
  uploads.detach();
  closePanel();
  await clearPanelSessions();
  try { if (persisted) await directoryRequest('/desktop/session', { method: 'DELETE' }); }
  finally {
    persisted = undefined;
    directory = [];
    await saveSession();
  }
  return { signedIn: false, panels: [] };
}

async function requestPanel(connection, pathname, method = 'GET', data, timeout = 180_000) {
  if (pathname.endsWith('/registration') && !appSettings.snapshot().autoRegister) throw new Error('Registration is disabled in app settings.');
  if (persisted?.subject !== connection.subject) throw new Error('Reconnect your Nileframe account.');
  const headers = { ...desktopHeaders };
  if (connection.accountId) headers['x-panel-account'] = connection.accountId;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await connection.session.fetch(new URL(API + pathname, connection.origin).href, {
    method, headers, body: data && JSON.stringify(data), redirect: 'error',
    credentials: 'include', signal: AbortSignal.timeout(timeout),
  });
  if (response.status === 204) return;
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error ?? 'The panel could not complete the request.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function connectUploads() {
  const panel = activePanel;
  if (!panel) throw new Error('Open a destination panel first.');
  const account = persisted;
  const epoch = panel.sessionEpoch ?? 0;
  const caps = await requestPanel(panel, '/capabilities');
  if (caps.protocol !== 1 || caps.installationId !== panel.id ||
      typeof caps.accountId !== 'string') {
    throw new Error('This panel could not verify the current account.');
  }
  if (activePanel !== panel || persisted !== account || (panel.sessionEpoch ?? 0) !== epoch) throw new Error('The selected panel changed.');
  panel.accountId = caps.accountId;
  panelView?.webContents.send('panel-state:capture');
  if (!caps.upload) throw new Error('This panel or account does not support desktop uploads.');
  if (!directory.some(entry => entry.id === panel.id && entry.origin === panel.origin && hasUploadRole(entry))) {
    throw new Error('Your access to this panel changed. Reopen the panel to confirm your permissions.');
  }
  panel.draftDetails = caps.upload.draftDetails === true;
  const attached = uploads.attach({ ...panel });
  uploadActivity?.confirm(attached);
  if (processor && !uploads.isAttached(processor.connection)) {
    await disableProcessor();
    if (!uploads.isAttached(attached)) throw new Error('The selected panel changed.');
  }
  panelView?.webContents.send('panel-uploads:progress', panelUploadProgress(uploads.snapshot()));
  return attached;
}

function panelUploadProgress(entries, panel = activePanel) {
  if (!panel?.accountId || appSettings.isLocked() || panel.subject !== persisted?.subject) return { jobs: [], registrationEnabled: false };
  return { registrationEnabled: appSettings.snapshot().autoRegister, jobs: entries.filter(job => job.panelId === panel.id && job.origin === panel.origin && job.accountId === panel.accountId)
    .map(({ id, name, status, progress, bytes, batchId, createdAt, completedAt }) => ({ id, name, status, progress, bytes, batchId, createdAt, completedAt })) };
}

function panelUploadHandler(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const record = panelContexts.get(event.sender.id);
    if (channel === 'panel-state:save' && (!record || event.sender.isDestroyed())) return;
    if (!record || event.sender !== record.view.webContents || event.senderFrame !== record.view.webContents.mainFrame ||
        !inside(event.senderFrame.url, record.panel.origin) || (appSettings.isLocked() && channel !== 'panel-uploads:browser-state') ||
        record.panel.subject !== persisted?.subject) throw new Error('Untrusted panel.');
    return handler(record, ...args);
  });
}

function savePanelPosition(record, input) {
  const account = persisted;
  if (!account || record.panel.subject !== account.subject || !record.panel.accountId) return;
  const position = panelPosition(input, record.panel.origin);
  if (!position) return;
  const saved = (account.savedPanels ?? []).find(item => item.id === record.panel.id && item.origin === record.panel.origin);
  if (!saved) return;
  saved.accountId = record.panel.accountId;
  saved.position = position;
  clearTimeout(positionSave);
  positionSave = setTimeout(() => { void saveSession().catch(() => undefined); }, 750).unref();
}

function warmStartupConnection() {
  const account = persisted;
  if (!account || appSettings.isLocked()) return;
  startupDirectory = { account, task: refresh().then(state => ({ state }), error => ({ error })) };
  const entry = (account.savedPanels ?? []).find(item => item.id === account.lastPanelId);
  if (!entry || !validOrigin(entry.origin) || !appSettings.snapshot().retainSessions ||
      Date.now() - account.authenticatedAt >= appSettings.snapshot().reauthDays * 86400000) return;
  // This request prepares only the short-lived binding nonce. No panel content
  // is displayed and no handoff is issued before the fresh directory check.
  const partition = 'persist:nileframe-' + challenge(account.subject + ':' + entry.id + ':' + entry.origin);
  const panelSession = session.fromPartition(partition);
  startupBinding = { account, entry, createdAt: Date.now(), task: panelSession.fetch(new URL(API + '/desktop/session', entry.origin).href, {
    headers: desktopHeaders, credentials: 'include', redirect: 'error', signal: AbortSignal.timeout(15000),
  }).then(async response => {
    const data = await response.json();
    return response.ok && opaque(data.nonce) ? data : undefined;
  }).catch(() => undefined) };
}

async function initialDirectory() {
  if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
  const early = startupDirectory;
  startupDirectory = undefined;
  if (early?.account === persisted) {
    const result = await early.task;
    if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
    if (early.account !== persisted && persisted) return refresh();
    if (result.error) throw result.error;
    return result.state;
  }
  return refresh();
}

function updateBrowserUploadState(record, active) {
  record.browserUploading = active === true;
  record.view.webContents.setBackgroundThrottling(!record.browserUploading);
  clearTimeout(record.pendingClose);
  if (!record.browserUploading && record.view !== panelView) {
    record.pendingClose = setTimeout(() => {
      if (!record.browserUploading && record.view !== panelView && !record.view.webContents.isDestroyed()) record.view.webContents.close();
    },15000).unref();
  }
}

let editingUpload = false;
async function editUpload(id, automatic = false) {
  if (editingUpload || appSettings.isLocked()) return;
  if (automatic && !appSettings.snapshot().autoRegister) return;
  const item = uploadActivity.snapshot().find(job => job.id === id);
  if (!item) throw new Error('Upload not found.');
  if (item.local === false) {
    if (automatic || !item.mediaId || !/^[A-Za-z0-9_-]{1,64}$/.test(item.mediaId)) throw new Error('This upload is not ready to edit.');
    editingUpload = true;
    try {
      if (!activePanel || activePanel.id !== item.panelId || activePanel.origin !== item.origin) await openPanel(item.panelId);
      const connection = await connectUploads();
      const view = panelView;
      if (!view || connection.accountId !== item.accountId || connection.origin !== item.origin) throw new Error('Reopen the upload with its original panel account.');
      const current = await requestPanel(connection,'/uploads/activity','GET',undefined,8000);
      if (current.accountId !== item.accountId || !Array.isArray(current.entries) || !current.entries.some(entry => entry.id === item.remoteId && entry.source === item.source && entry.mediaId === item.mediaId)) throw new Error('Refresh upload activity before editing this media.');
      if (!uploads.isAttached(connection) || appSettings.isLocked() || panelView !== view) throw new Error('The panel connection changed.');
      await loadPanelPage(view.webContents,new URL(`/admin/media/${item.mediaId}/edit`,connection.origin));
      if (appSettings.isLocked() || panelView !== view) return;
      settingsVisible = false;
      uploadsVisible = false;
      view.setVisible(true);
      launcher.webContents.send('launcher:command','return');
    } finally { editingUpload = false; }
    return;
  }
  if (!item.mediaId && !appSettings.snapshot().autoRegister) throw new Error('Enable desktop registration in app settings to edit uploads.');
  if (automatic && (!activePanel || activePanel.id !== item.panelId || activePanel.origin !== item.origin ||
      activePanel.accountId !== item.accountId || settingsVisible)) return;
  const draftPath = `/admin/uploads/${id}`;
  if (automatic && panelView && new URL(panelView.webContents.getURL()).pathname === draftPath) {
    await uploads.consumeAutoEdit(id); // The draft page flushes its own pending changes before redirecting.
    return;
  }
  if (automatic && !uploadsVisible) { await uploads.consumeAutoEdit(id); return; }
  editingUpload = true;
  try {
    if (!activePanel || activePanel.id !== item.panelId || activePanel.origin !== item.origin) await openPanel(item.panelId);
    const connection = await connectUploads();
    const view = panelView;
    const panel = activePanel;
    if (!view || connection.accountId !== item.accountId || connection.origin !== item.origin) throw new Error('Reopen the upload with its original panel account.');
    const current = new URL(view.webContents.getURL());
    if (/^\/admin\/uploads\/[0-9a-f-]{36}$/.test(current.pathname)) {
      const flushed = await Promise.race([
        view.webContents.executeJavaScript('window.nileframeUploadDraftFlush ? window.nileframeUploadDraftFlush().catch(() => false) : true'),
        new Promise(resolve => setTimeout(() => resolve(false), 16000)),
      ]);
      if (!flushed) throw new Error('Save the current upload details before opening another editor.');
    }
    const { state, autoEdit } = await uploads.editor(id);
    let target = draftPath + (autoEdit ? '?autoEdit=1' : '');
    if (state.mediaId) {
      if (connection.draftDetails) {
        const result = await requestPanel(connection, `/uploads/${id}/editor`, 'POST', { revision: state.revision });
        if (result.path !== `/admin/media/${state.mediaId}/edit`) throw new Error('The panel returned an invalid editor.');
      }
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(state.mediaId)) throw new Error('The panel returned an invalid media ID.');
      target = `/admin/media/${state.mediaId}/edit`;
    } else if (!connection.draftDetails) throw new Error('Update this panel to edit details during uploads.');
    if (activePanel !== panel || panelView !== view || appSettings.isLocked() || (!state.mediaId && !appSettings.snapshot().autoRegister) || !uploads.isAttached(connection)) throw new Error('The panel connection changed.');
    if (automatic) await uploads.consumeAutoEdit(id);
    const navigated = await view.webContents.executeJavaScript(`Boolean(window.nileframeNavigateEditor && window.nileframeNavigateEditor(${JSON.stringify(target)}))`);
    if (!navigated) await loadPanelPage(view.webContents, new URL(target, connection.origin));
    if (activePanel !== panel || panelView !== view || appSettings.isLocked()) return;
    settingsVisible = false;
    uploadsVisible = false;
    view.setVisible(true);
    launcher.webContents.send('launcher:command', 'return');
  } finally { editingUpload = false; }
}

async function pickUploads(options) {
  const connection = await connectUploads();
  const folders = options.folders === true;
  if (!appSettings.snapshot().autoRegister) {
    const view = panelView;
    if (!view || activePanel?.accountId !== connection.accountId) throw new Error('Reopen the destination panel.');
    if (view !== panelView || appSettings.isLocked()) throw new Error('The panel connection changed.');
    uploadsVisible = false;
    view.setVisible(true);
    launcher.webContents.send('launcher:command', 'return');
    // This is the panel's existing browser input and upload pipeline, including worker registration.
    const opened = await view.webContents.executeJavaScript(`new Promise(resolve => {
      const end = Date.now() + 10000;
      function pick() {
        const input = document.querySelector('#global-media-upload');
        if (!input) { if (Date.now() < end) return setTimeout(pick,100); resolve(false); return; }
        input.value = '';
        input.webkitdirectory = ${folders ? 'true' : 'false'};
        const reset = () => { input.webkitdirectory = false; input.removeEventListener('change',reset); input.removeEventListener('cancel',reset); };
        input.addEventListener('change',reset,{once:true}); input.addEventListener('cancel',reset,{once:true});
        input.click(); resolve(true);
      }
      pick();
    })`, true);
    if (!opened) throw new Error('Use Upload media in the panel to select files.');
    return uploads.snapshot();
  }
  const pick = await dialog.showOpenDialog(launcher, {
    properties: [folders ? 'openDirectory' : 'openFile', 'multiSelections'],
    ...(folders ? {} : { filters: [
      { name: 'Photos and videos', extensions: ['jpg','jpeg','png','mp4','mov','mkv','avi','webm','m4v'] },
    ] }),
  });
  if (pick.canceled) return uploads.snapshot();
  if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
  if (!appSettings.snapshot().autoRegister) throw new Error('The upload mode changed. Select the files again to use the panel uploader.');
  return uploads.enqueue(connection, pick.filePaths, {
    folders, hidden: options.hidden === true, autoRegister: appSettings.snapshot().autoRegister,
    tags: Array.isArray(options.tags) ? options.tags.filter(value => typeof value === 'string').slice(0,24) : [],
    albums: Array.isArray(options.albums) ? options.albums.filter(value => typeof value === 'string').slice(0,24) : [],
  });
}
function processorEnabled(connection = activePanel) {
  return Boolean(connection && processor?.ready && uploads.isAttached(processor.connection) &&
    processor.connection.id === connection.id &&
    processor.connection.origin === connection.origin &&
    processor.connection.subject === connection.subject &&
    (!connection.accountId || processor.connection.accountId === connection.accountId));
}

function notifyProcessor() {
  if (launcher && !launcher.isDestroyed()) launcher.webContents.send('processor:changed', processorEnabled());
}

async function disableProcessor() {
  const current = processor;
  processor = undefined;
  notifyProcessor();
  if (!current) return;
  await require('./processor-manager.cjs').stopProcessor(current.child);
  await requestPanel(current.connection, '/processor/devices', 'DELETE', { id: current.device.id })
    .catch(() => undefined);
}

async function setProcessor(enabled) {
  if (changingProcessor) throw new Error('The processor is already changing state.');
  changingProcessor = true;
  try {
    if (enabled !== true) {
      await disableProcessor();
      return false;
    }
    const connection = await connectUploads();
    if (processorEnabled(connection)) return true;
    await disableProcessor();
    if (!uploads.isAttached(connection)) throw new Error('Reconnect to the panel to enable its processor.');
    const device = await requestPanel(connection, '/processor/devices', 'POST', { name: 'Nileframe Desktop' });
    try {
      if (!uploads.isAttached(connection)) throw new Error('Reconnect to the panel to enable its processor.');
      const { child, listening } = require('./processor-manager.cjs').startProcessor(connection, device);
      const current = { child, connection, device, ready: false };
      processor = current;
      child.once('exit', () => {
        if (processor !== current) return;
        processor = undefined;
        notifyProcessor();
        void requestPanel(connection, '/processor/devices', 'DELETE', { id: device.id }).catch(() => undefined);
      });
      await listening;
      if (processor !== current || !uploads.isAttached(connection)) {
        throw new Error('Reconnect to the panel to enable its processor.');
      }
      current.ready = true;
      notifyProcessor();
      return true;
    } catch (error) {
      await disableProcessor();
      await requestPanel(connection, '/processor/devices', 'DELETE', { id: device.id }).catch(() => undefined);
      throw error;
    }
  } finally {
    changingProcessor = false;
  }
}

function trustedHandler(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const source = event.sender === launcher?.webContents ? launcher
      : event.sender === settingsWindow?.webContents && settingsChannels.has(channel) ? settingsWindow : undefined;
    if (!source || event.senderFrame !== source.webContents.mainFrame ||
        event.senderFrame.url !== (source === launcher ? launchUrl : settingsUrl)) throw new Error('Untrusted window.');
    if (appSettings.isLocked() && !['app:state','app:unlock','app:recover','launcher:view-menu','launcher:theme-menu','launcher:settings-menu'].includes(channel)) {
      throw new Error('Unlock Nileframe first.');
    }
    return handler(...args);
  });
}

function configureLauncherMenu(window) {
  window.setMenu(Menu.buildFromTemplate([{ label: 'Nileframe', submenu: [
    { label: 'My Panels', accelerator: 'CommandOrControl+Shift+P', click: () => sendLauncherCommand('panels', true) },
    { label: 'Uploads', accelerator: 'CommandOrControl+Shift+U', click: () => sendLauncherCommand('uploads') },
    { label: 'Return to panel', click: () => activePanel && sendLauncherCommand('return') },
    { type: 'separator' },
    { label: 'Sign out', click: () => sendLauncherCommand('signout') },
    { label: 'Exit Nileframe', click: () => app.quit() },
  ] }, { label: 'View', submenu: viewMenuItems() }]));
  window.setMenuBarVisibility(false);
}

function sendLauncherCommand(name, allowSignedOut = false) {
  if (launcher && !launcher.isDestroyed() && !opening && (persisted || allowSignedOut)) {
    launcher.webContents.send('launcher:command', name);
  }
}

function visiblePanelContents() {
  const contents = panelView?.webContents;
  return settingsVisible || appSettings.isLocked() || uploadsVisible || opening || contents?.isDestroyed() ? undefined : contents;
}

function changeZoom(change) {
  const contents = visiblePanelContents();
  const current = contents ? contents.getZoomLevel() : workspaceZoom;
  const level = change === 0 ? 0 : Math.max(-3, Math.min(4, current + change));
  if (contents) {
    contents.setZoomLevel(level);
  } else {
    workspaceZoom = level;
    launcher?.webContents.send('launcher:zoom', 1.2 ** level);
  }
}

function viewMenuItems() {
  return [
    { label: visiblePanelContents() ? 'Reload panel' : 'Reload launcher', accelerator: 'CommandOrControl+R',
      click: () => (visiblePanelContents() ?? launcher?.webContents)?.reload() },
    { type: 'separator' },
    { label: 'Zoom in', accelerator: 'CommandOrControl+Plus', click: () => changeZoom(1) },
    { label: 'Zoom out', accelerator: 'CommandOrControl+-', click: () => changeZoom(-1) },
    { label: 'Actual size', accelerator: 'CommandOrControl+0', click: () => changeZoom(0) },
    { type: 'separator' },
    { label: launcher?.isFullScreen() ? 'Exit full screen' : 'Full screen', accelerator: 'F11',
      click: () => launcher && !launcher.isDestroyed() && launcher.setFullScreen(!launcher.isFullScreen()) },
    { label: 'Minimize window', click: () => launcher?.minimize() },
  ];
}

function openViewMenu() {
  const items = viewMenuItems();
  if (persisted) {
    items.push({ type: 'separator' },
      { label: 'Return to panel', enabled: Boolean(activePanel && uploadsVisible),
        click: () => sendLauncherCommand('return') },
      { label: 'Sign out', click: () => sendLauncherCommand('signout') });
  }
  items.push({ type: 'separator' }, { label: 'Exit Nileframe', click: () => app.quit() });
  Menu.buildFromTemplate(items).popup({ window: launcher });
}

function openThemeMenu() {
  const items = Object.entries(themes).map(([theme, label]) => ({
    label, type: 'radio', checked: nativeTheme.themeSource === theme,
    click: () => {
      try {
        savePreference(themeFile(), theme);
        nativeTheme.themeSource = theme;
      } catch {
        dialog.showErrorBox('Nileframe appearance', 'The theme could not be saved.');
      }
    },
  }));
  Menu.buildFromTemplate(items).popup({ window: launcher });
}

function titleBarColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#000000', symbolColor: '#f4f4f5', height: titleBarHeight }
    : { color: '#ffffff', symbolColor: '#171717', height: titleBarHeight };
}

async function startLauncher() {
  try { dashboardOrigin(); } catch (error) {
    dialog.showErrorBox('Nileframe setup', error.message);
    app.quit();
    return;
  }
  localPasskeys = createLocalPasskeys({ BrowserWindow, session, parent: () => settingsWindow ?? launcher, isCurrent: () => !quitting });
  appSettings = createAppSettings({ safeStorage, file: path.join(app.getPath('userData'), 'app-settings.enc'), passkeys: localPasskeys });
  await appSettings.load();
  const [theme, savedSize] = await Promise.all([
    readFile(themeFile(), 'utf8').catch(() => 'system'), readWindowSize(), readSession(),
  ]);
  if (Object.hasOwn(themes, theme)) nativeTheme.themeSource = theme;
  const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(savedSize.width ?? 1250, workArea.width);
  const height = Math.min(savedSize.height ?? Math.min(860, Math.floor(workArea.height * 0.94)), workArea.height);
  if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId('com.nileframe.desktop');
  launcher = new BrowserWindow({
    title: 'Nileframe',
    icon: path.join(__dirname, 'nileframe-transparent.png'),
    width,
    height,
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
    backgroundColor: titleBarColors().color,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(),
    minWidth: Math.min(320, width),
    minHeight: Math.min(360, height),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  configureLauncherMenu(launcher);
  const updateTitleBar = () => launcher.setTitleBarOverlay(titleBarColors());
  nativeTheme.on('updated', updateTitleBar);
  launcher.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  launcher.webContents.on('will-navigate', event => event.preventDefault());
  launcher.webContents.on('did-finish-load', () => launcher.webContents.send('launcher:zoom', 1.2 ** workspaceZoom));
  uploads = createQueue({
    app, safeStorage, currentSubject: () => persisted?.subject, requestPanel,
    registrationEnabled: () => appSettings.snapshot().autoRegister,
    onRegistered: id => editUpload(id, true),
    selectedProcessor: connection => processorEnabled(connection) ? processor.device.id : undefined,
    publish: entries => {
      for (const record of panelContexts.values()) if (!record.view.webContents.isDestroyed()) record.view.webContents.send('panel-uploads:progress', panelUploadProgress(entries,record.panel));
      if (uploadsVisible) uploadActivity?.emit();
    },
  });
  uploadActivity = createUploadActivity({ queue: uploads, requestPanel,
    allowed: connection => !appSettings.isLocked() && connection.subject === persisted?.subject && directory.some(entry => entry.id === connection.id && entry.origin === connection.origin && hasUploadRole(entry)),
    publish: entries => { if (uploadsVisible && launcher && !launcher.isDestroyed()) launcher.webContents.send('uploads:events', entries); },
  });
  await uploads.restore();
  warmStartupConnection();
  trustedHandler('directory:list', initialDirectory);
  trustedHandler('directory:signin', signIn);
  trustedHandler('directory:signout', signOut);
  trustedHandler('panel:open', openPanel);
  trustedHandler('panel:close', closePanel);
  trustedHandler('launcher:view-menu', openViewMenu);
  trustedHandler('launcher:theme-menu', openThemeMenu);
  trustedHandler('launcher:settings-menu', openSettingsMenu);
  trustedHandler('app:state', () => ({ ...appSettings.snapshot(), version: app.getVersion(), canProcess: Boolean(activePanel && hasUploadRole(activePanel)) }));
  trustedHandler('app:preferences', updateAppPreferences);
  trustedHandler('app:lock', lockApp);
  trustedHandler('app:unlock', async (password, code) => appSettings.unlock(password, code));
  trustedHandler('app:recover', async code => appSettings.recover(code));
  trustedHandler('app:password', input => appSettings.setPassword(input));
  trustedHandler('app:pin', input => appSettings.setPin(input));
  trustedHandler('app:passkey-add', proof => appSettings.addPasskey(proof));
  trustedHandler('app:method-remove', (method,id,proof) => appSettings.removeMethod(method,id,proof));
  trustedHandler('app:disable-lock', (password, code) => appSettings.disableLock(password, code));
  trustedHandler('app:authenticator-start', (password, code) => appSettings.beginAuthenticator(password, code));
  trustedHandler('app:authenticator-confirm', code => appSettings.confirmAuthenticator(code));
  trustedHandler('app:authenticator-disable', (password, code) => appSettings.disableAuthenticator(password, code));
  trustedHandler('app:settings-close', () => {
    if (settingsWindow) { settingsWindow.close(); return Boolean(activePanel); }
    settingsVisible = false;
    if (panelView && !uploadsVisible) panelView.setVisible(true);
    return Boolean(activePanel);
  });
  trustedHandler('app:portfolio', () => shell.openExternal('https://www.nadith.pro'));
  trustedHandler('panel:visible', visible => {
    settingsVisible = false;
    uploadsVisible = visible === false;
    panelView?.setVisible(visible === true);
  });
  trustedHandler('uploads:list', () => {
    void (async () => {
      if (activePanel) await connectUploads().catch(() => undefined);
      await uploadActivity.refresh();
    })().catch(() => undefined);
    void uploads.refreshProcessing().catch(() => undefined);
    return uploadActivity.snapshot();
  });
  trustedHandler('uploads:options', async () => ({
    ...await requestPanel(await connectUploads(), '/albums'), processorEnabled: processorEnabled(), desktopRegistration: appSettings.snapshot().autoRegister,
  }));
  trustedHandler('uploads:add', async options => { await pickUploads(options); return uploadActivity.snapshot(); });
  trustedHandler('uploads:retry', async id => { await uploads.retry(id); return uploadActivity.snapshot(); });
  trustedHandler('uploads:register', async id => {
    if (!appSettings.snapshot().autoRegister) throw new Error('Enable registration in app settings first.');
    await uploads.registerNow(id);
    return uploadActivity.snapshot();
  });
  trustedHandler('uploads:edit', id => editUpload(id));
  panelUploadHandler('panel-uploads:progress', record => panelUploadProgress(uploads.snapshot(),record.panel));
  panelUploadHandler('panel-uploads:browser-state', updateBrowserUploadState);
  panelUploadHandler('panel-uploads:open', record => { if (record.view === panelView) sendLauncherCommand('uploads'); });
  panelUploadHandler('panel-state:save', savePanelPosition);
  trustedHandler('uploads:remove', async id => {
    const item = uploadActivity.snapshot().find(job => job.id === id);
    if (!item) throw new Error('Upload not found.');
    if (item.local !== false) await uploads.remove(id);
    else if (!item.mediaId) throw new Error('Manage this upload on its original device.');
    await uploadActivity.dismiss(item);
    return uploadActivity.snapshot();
  });
  trustedHandler('processor:set', enabled => updateAppPreferences({ processorEnabled: enabled === true }));
  launcher.on('resize', layout);
  for (const event of ['enter-full-screen','leave-full-screen','maximize','unmaximize']) launcher.on(event, layout);
  launcher.contentView.on('bounds-changed', layout);
  launcher.on('close', () => {
    const { width: lastWidth, height: lastHeight } = launcher.getNormalBounds();
    if (!savedSize.width || lastWidth !== width || lastHeight !== height) {
      try { savePreference(windowSizeFile(), JSON.stringify({ width: lastWidth, height: lastHeight })); }
      catch { /* An unavailable preference file must allow the window to close. */ }
    }
    closePanel();
  });
  const refreshTimer = setInterval(async () => {
    if (!persisted || appSettings.isLocked() || signingIn || opening || directoryRefresh) return;
    const wasOpen = Boolean(activePanel);
    const state = await refresh().catch(() => undefined);
    if (state && (!state.signedIn || (wasOpen && !activePanel)) && !launcher.isDestroyed()) {
      launcher.webContents.send('directory:changed', state);
    }
    if (uploadsVisible && launcher.isVisible() && !launcher.isMinimized()) {
      void uploads.refreshProcessing().catch(() => undefined);
    }
  }, 60_000);
  refreshTimer.unref();
  const activityTimer = setInterval(() => {
    if (!persisted || appSettings.isLocked()) return;
    void uploadActivity.report().catch(() => undefined);
    if (uploadsVisible && launcher.isVisible() && !launcher.isMinimized()) void uploadActivity.refresh().catch(() => undefined);
  },4000);
  activityTimer.unref();
  const idleTimer = setInterval(() => {
    const idle = appSettings.snapshot().idleMinutes;
    if (idle && powerMonitor.getSystemIdleTime() >= idle * 60) lockApp();
  }, 15_000);
  idleTimer.unref();
  powerMonitor.on('lock-screen', lockApp);
  powerMonitor.on('suspend', lockApp);
  launcher.once('closed', () => {
    clearInterval(activityTimer);
    clearInterval(refreshTimer);
    clearInterval(idleTimer);
    powerMonitor.off('lock-screen', lockApp);
    powerMonitor.off('suspend', lockApp);
    nativeTheme.off('updated', updateTitleBar);
  });
  await launcher.loadFile(launchPath);
}

// Keep one owner of the encrypted queue and local processor per Windows profile.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!launcher || launcher.isDestroyed()) return;
    if (launcher.isMinimized()) launcher.restore();
    launcher.show();
    launcher.focus();
  });
  void app.whenReady().then(startLauncher).catch(error => {
    dialog.showErrorBox('Nileframe could not start', error.message);
    app.quit();
  });
} else {
  app.quit();
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', event => {
  if (quitting || !appSettings) return;
  event.preventDefault();
  quitting = true;
  localPasskeys?.cancel();
  void (async () => {
    await disableProcessor();
    await appSettings.flush();
    clearTimeout(positionSave);
    await saveSession();
    await sessionSave.catch(() => undefined);
    if (appSettings?.snapshot().retainSessions) {
      await Promise.allSettled([...partitions.values()].map(panel => panel.session.cookies.flushStore()));
    } else {
      if (persisted) await directoryRequest('/desktop/session', { method: 'DELETE' }).catch(() => undefined);
      persisted = undefined;
      await clearPanelSessions();
      await saveSession();
    }
  })().finally(() => app.quit());
});
function showAppSettings() {
  settingsVisible = true;
  panelView?.setVisible(false);
  launcher?.webContents.send('launcher:command', appSettings.isLocked() ? 'unlock' : 'settings');
}
function showAdvancedSettings() {
  if (appSettings.isLocked()) return showAppSettings();
  if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.focus(); return; }
  const area = screen.getDisplayMatching(launcher.getBounds()).workArea;
  const popup = new BrowserWindow({
    parent: launcher, modal: true, title: 'Nileframe — Advanced settings',
    width: Math.min(720, area.width), height: Math.min(800, area.height - 32),
    minWidth: Math.min(360, area.width), minHeight: Math.min(420, area.height - 32),
    backgroundColor: titleBarColors().color, autoHideMenuBar: true,
    icon: path.join(__dirname,'nileframe-transparent.png'), show: false,
    webPreferences: { preload: path.join(__dirname,'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  settingsWindow = popup;
  popup.setMenu(null);
  popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  popup.webContents.on('will-navigate', event => event.preventDefault());
  popup.on('closed', () => {
    if (settingsWindow === popup) settingsWindow = undefined;
    localPasskeys?.cancel();
  });
  popup.once('ready-to-show', () => popup.show());
  void popup.loadURL(settingsUrl);
}
function lockApp() {
  if (!appSettings || !appSettings.snapshot().lockEnabled) return;
  const alreadyLocked = appSettings.isLocked();
  appSettings.lock();
  localPasskeys?.cancel();
  settingsWindow?.close();
  if (alreadyLocked) return;
  showAppSettings();
  launcher?.webContents.send('app:changed', appSettings.snapshot());
}
async function updateAppPreferences(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid app settings.');
  if (appSettings.isLocked()) throw new Error('Unlock Nileframe first.');
  const previous = appSettings.snapshot();
  if (typeof input.processorEnabled === 'boolean' && input.processorEnabled !== previous.processorEnabled) {
    if (input.processorEnabled) await connectUploads();
    await setProcessor(input.processorEnabled);
  }
  let state;
  try { state = await appSettings.update(input); }
  catch (error) { if (input.processorEnabled && !previous.processorEnabled) await disableProcessor(); throw error; }
  await saveSession();
  launcher?.webContents.send('app:changed', state);
  settingsWindow?.webContents.send('app:changed', state);
  panelView?.webContents.send('panel-uploads:progress', panelUploadProgress(uploads.snapshot()));
  if (uploadsVisible) launcher?.webContents.send('uploads:events', uploads.snapshot());
  return state;
}
function openSettingsMenu() {
  const prefs = appSettings.snapshot();
  const update = patch => { void updateAppPreferences(patch).catch(error => dialog.showErrorBox('Nileframe settings', error.message)); };
  const items = [
    { label: 'Keep panel sessions after closing', type: 'checkbox', checked: prefs.retainSessions, enabled: !prefs.locked,
      click: item => update({ retainSessions: item.checked }) },
    { label: 'Ask to sign in again', enabled: !prefs.locked, submenu: [1,7,30].map(days => ({ label: days === 1 ? 'Every day' : `Every ${days} days`, type: 'radio', checked: prefs.reauthDays === days, click: () => update({ reauthDays: days }) })) },
    { type: 'separator' },
    { label: 'Register uploaded files', type: 'checkbox', checked: prefs.autoRegister, enabled: !prefs.locked,
      click: item => update({ autoRegister: item.checked }) },
    { label: 'Process video on this PC', type: 'checkbox', checked: prefs.processorEnabled,
      enabled: !prefs.locked && (prefs.processorEnabled || Boolean(activePanel && hasUploadRole(activePanel))), click: item => update({ processorEnabled: item.checked }) },
    { type: 'separator' },
    { label: prefs.locked ? 'Unlock app...' : 'Advanced...', click: showAdvancedSettings },
    { label: 'Lock now', enabled: prefs.lockEnabled && !prefs.locked, accelerator: 'CommandOrControl+L', click: lockApp },
  ];
  Menu.buildFromTemplate(items).popup({ window: launcher });
}
