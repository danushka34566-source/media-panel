const status = document.querySelector('#status');
const panels = document.querySelector('#panels');
const signIn = document.querySelector('#signin');
const pageTitle = document.querySelector('#page-title');
const toolbar = document.querySelector('#toolbar');
const returnPanel = document.querySelector('#return-panel');
const refreshPanels = document.querySelector('#refresh-panels');
const panelEmpty = document.querySelector('#panel-empty');
const panelFilter = document.querySelector('#panel-filter');
const panelSearch = document.querySelector('#panel-search');
const panelDirectory = document.querySelector('#panel-directory');
const panelNoResults = document.querySelector('#panel-no-results');
const directoryTools = document.querySelector('#directory-tools');
const api = window.nileframe;
const directoryPage = document.querySelector('#directory');
const uploadPage = document.querySelector('#upload-page');
const uploadStatus = document.querySelector('#upload-status');
const uploadOptions = document.querySelector('#upload-options');
const uploadUnavailable = document.querySelector('#upload-unavailable');
const uploadSettings = document.querySelector('#upload-settings');
const queue = document.querySelector('#queue');
const queueEmpty = document.querySelector('#queue-empty');
const queueCount = document.querySelector('#queue-count');
const queueRows = new Map();
const albums = document.querySelector('#albums');
const albumsEmpty = document.querySelector('#albums-empty');
const tags = document.querySelector('#tags');
const hiddenMedia = document.querySelector('#hidden-media');
let appState;
let activePanel;
let openingPanel = false;
let uploadVisit = 0;
let albumPanelId;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg';
  const symbol = document.createElementNS(namespace, 'svg');
  symbol.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', '#icon-' + name);
  symbol.append(use);
  return symbol;
}

function setCurrentPage(command) {
  for (const button of toolbar.querySelectorAll('[data-command]')) {
    if (button.dataset.command === command) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function showDirectory() {
  if (appState?.locked) return;
  settingsPage.hidden = true;
  lockPage.hidden = true;
  clearSecurityFields();
  uploadVisit++;
  directoryPage.hidden = false;
  uploadPage.hidden = true;
  returnPanel.hidden = true;
  setCurrentPage(activePanel ? undefined : 'panels');
}

const processorStatuses = {
  pending: 'Queued for video processing',
  processing: 'Processing video',
  ready: 'Video ready',
  failed: 'Video processing failed',
};

function queueStatus(job) {
  const label = processorStatuses[job.processorStatus] || job.status;
  return job.status === 'Transferring' ? label + ' ' + job.progress + '%' : label;
}

function queueButton(job, label, action, primary = false) {
  const button = element('button', primary ? 'button primary' : 'button', label);
  button.type = 'button';
  button.dataset.action = label;
  button.setAttribute('aria-label', label + ' ' + job.name);
  button.onclick = () => run(uploadStatus, button, async () => showQueue(await action(job.id)));
  return button;
}

function queueRow(job) {
  const row = element('li', 'queue-row');
  row.dataset.job = job.id;
  const fileIcon = element('span', 'icon-tile');
  fileIcon.append(icon('file'));
  const file = element('div', 'queue-file');
  const title = element('span', 'queue-name', job.name);
  title.title = job.name;
  file.append(title, element('span', 'queue-panel', job.panel));
  if (job.error) file.append(element('p', 'queue-error', job.error));
  if (job.status === 'Transferring') {
    const progress = element('progress', 'queue-progress');
    progress.max = 100;
    progress.value = job.progress;
    progress.setAttribute('aria-label', 'Upload progress for ' + job.name);
    file.append(progress);
  }

  const actions = element('div', 'queue-actions');
  actions.append(element('span', 'badge', queueStatus(job)));
  if (job.editable) actions.append(queueButton(job, job.mediaId ? 'Edit media' : 'Edit details', async id => { await api.editUpload(id); return api.uploads(); }));
  if (job.status === 'Paused') actions.append(queueButton(job, 'Retry', api.retryUpload, true));
  if (job.status === 'Awaiting registration') actions.append(queueButton(job, 'Register', api.registerUpload, true));
  if (['Queued', 'Paused', 'Awaiting registration', 'Published', 'Sent to video processor'].includes(job.status)) {
    actions.append(queueButton(job, job.mediaId ? 'Clear' : 'Cancel', api.removeUpload));
  }
  row.append(fileIcon, file, actions);
  return row;
}

function updateQueueRow(job) {
  const previous = queueRows.get(job.id);
  const old = previous?.job;
  if (!old || old.name !== job.name || old.panel !== job.panel ||
      old.status !== job.status || old.error !== job.error ||
      old.editable !== job.editable || old.processorStatus !== job.processorStatus || Boolean(old.mediaId) !== Boolean(job.mediaId)) {
    const row = queueRow(job);
    previous?.row.replaceWith(row);
    queueRows.set(job.id, { job, row });
    return row;
  }
  if (job.status === 'Transferring' && old.progress !== job.progress) {
    previous.row.querySelector('progress').value = job.progress;
    previous.row.querySelector('.badge').textContent = queueStatus(job);
  }
  previous.job = job;
  return previous.row;
}

function showQueue(jobs) {
  const focused = queue.contains(document.activeElement) ? document.activeElement : null;
  const jobId = focused?.closest('[data-job]')?.dataset.job;
  const visibleIds = new Set(jobs.map(job => job.id));
  for (const [id, { row }] of queueRows) {
    if (visibleIds.has(id)) continue;
    row.remove();
    queueRows.delete(id);
  }

  // Keep unchanged controls mounted when a different file advances.
  let previousRow = null;
  for (const job of jobs) {
    const row = updateQueueRow(job);
    const nextRow = previousRow ? previousRow.nextElementSibling : queue.firstElementChild;
    if (row !== nextRow) queue.insertBefore(row, nextRow);
    previousRow = row;
  }
  const count = String(jobs.length);
  if (queueCount.textContent !== count) {
    queueCount.textContent = count;
    queueEmpty.hidden = Boolean(jobs.length);
    queueCount.hidden = !jobs.length;
  }
  if (jobId && focused !== document.activeElement && focused.dataset.action) {
    queueRows.get(jobId)?.row
      ?.querySelector('[data-action="' + CSS.escape(focused.dataset.action) + '"]')
      ?.focus({ preventScroll: true });
  }
}

function formatError(error) {
  return (error?.message || String(error)).replace(/^Error invoking remote method[^:]+: (?:Error: )?/, '');
}

async function run(feedback, button, action) {
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) { feedback.textContent = formatError(error); }
  finally { if (button) button.disabled = false; }
}

function panelRow(entry) {
  const row = element('article', 'panel-row');
  row.dataset.panel = entry.id;
  const host = new URL(entry.origin).host;
  row.dataset.search = (entry.name + ' ' + host).toLocaleLowerCase();
  const mark = element('span', 'panel-mark');
  mark.append(icon('panels'));
  const identity = element('div', 'panel-identity');
  const role = entry.requiresLink ? 'Link required' :
    ({ superadmin: 'Super admin', admin: 'Admin', user: 'User' })[entry.role] || entry.role;
  const details = element('div', 'panel-details');
  const name = element('h2', null, entry.name);
  name.title = entry.name;
  const address = element('p', null, host);
  address.title = host;
  details.append(name, address);
  const access = element('span', entry.requiresLink ? 'panel-role badge emphasis' : 'panel-role badge', role);
  identity.append(mark, details);
  const button = element('button', 'button panel-open');
  button.type = 'button';
  const label = entry.requiresLink ? 'Link account' : 'Open panel';
  button.setAttribute('aria-label', label + ' ' + entry.name);
  const buttonLabel = element('span', null, label);
  button.append(buttonLabel, icon('arrow'));
  button.onclick = () => run(status, button, async () => {
    const buttons = [refreshPanels, ...panels.querySelectorAll('button')];
    openingPanel = true;
    buttons.forEach(control => { control.disabled = true; });
    buttonLabel.textContent = entry.requiresLink ? 'Opening browser…' : 'Opening…';
    status.textContent = entry.requiresLink ? 'Opening account confirmation…' : 'Signing in to ' + entry.name + '…';
    try {
      if (!await api.open(entry.id)) {
        status.textContent = 'Complete the link in your browser, then refresh My Panels.';
        return;
      }
      activePanel = entry;
      status.textContent = 'Connected to ' + entry.name + '.';
      setCurrentPage();
    } finally {
      openingPanel = false;
      buttonLabel.textContent = label;
      buttons.forEach(control => { control.disabled = false; });
    }
  });
  row.append(identity, access, button);
  return row;
}

function filterPanels() {
  const query = panelFilter.value.trim().toLocaleLowerCase();
  let found = false;
  for (const row of panels.children) {
    row.hidden = !row.dataset.search.includes(query);
    found ||= !row.hidden;
  }
  panelNoResults.hidden = !query || found;
}

function display({ signedIn, panels: entries, reauthRequired }) {
  if (appState?.locked) return;
  activePanel = undefined;
  panels.replaceChildren(...entries.map(panelRow));
  if (entries.length < 2) panelFilter.value = '';
  filterPanels();
  signIn.hidden = signedIn;
  panelEmpty.hidden = !signedIn || entries.length > 0;
  panelDirectory.hidden = !signedIn || entries.length === 0;
  directoryTools.hidden = !signedIn;
  panelSearch.hidden = entries.length < 2;
  toolbar.dataset.signedIn = String(signedIn);
  directoryPage.classList.toggle('signed-out', !signedIn);
  pageTitle.textContent = signedIn ? 'My Panels' : reauthRequired ? 'Verify your account' : 'Sign in to Nileframe';
  signIn.textContent = reauthRequired ? 'Sign in again' : 'Continue with Nileframe';
  const available = entries.filter(panel => !panel.requiresLink).length;
  status.textContent = signedIn
    ? available === 1 ? '1 panel ready to open.' :
      available ? available + ' panels ready to open.' :
        entries.length ? 'Link an account to open its panel.' : 'Your connected Media Panels.'
    : reauthRequired ? 'Sign in again to continue. Your verification interval is set in app Settings.' : 'Sign in to see the Media Panels you can access.';
  if (!signedIn) {
    showQueue([]);
    albumPanelId = undefined;
    albums.replaceChildren();
    tags.value = '';
    hiddenMedia.checked = false;
  }
  showDirectory();
}

async function showInitialDirectory(state) {
  const entry = state.panels.find(panel => panel.id === state.startupPanelId && !panel.requiresLink);
  if (!entry) { display(state); return; }
  openingPanel = true;
  signIn.hidden = true;
  panelDirectory.hidden = true;
  panelEmpty.hidden = true;
  directoryTools.hidden = true;
  toolbar.dataset.signedIn = 'true';
  directoryPage.classList.remove('signed-out');
  pageTitle.textContent = entry.name;
  status.textContent = 'Opening your last panel…';
  try {
    if (!await api.open(entry.id)) { display(state); return; }
    activePanel = entry;
    setCurrentPage();
  } catch (error) {
    display(state);
    throw error;
  } finally { openingPanel = false; }
}

function showAlbums(items, panelId) {
  const selected = new Set(albumPanelId === panelId ? chosenAlbums() : []);
  albums.replaceChildren(...items.map(({ id, title }) => {
    const label = element('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = id;
    checkbox.checked = selected.has(id);
    label.append(checkbox, element('span', null, title));
    return label;
  }));
  albumPanelId = panelId;
  albumsEmpty.hidden = items.length > 0;
}

function chosenAlbums() {
  return Array.from(albums.querySelectorAll('input:checked'), input => input.value);
}

function showUploadUnavailable(title, description) {
  document.querySelector('#upload-unavailable-title').textContent = title;
  document.querySelector('#upload-unavailable-description').textContent = description;
  uploadUnavailable.hidden = false;
}

async function showUploads() {
  if (appState?.locked) return;
  settingsPage.hidden = true;
  lockPage.hidden = true;
  clearSecurityFields();
  const visit = ++uploadVisit;
  const destination = activePanel;
  await api.showPanel(false);
  if (visit !== uploadVisit) return;
  directoryPage.hidden = true;
  uploadPage.hidden = false;
  setCurrentPage('uploads');
  returnPanel.hidden = !destination;
  uploadOptions.hidden = true;
  uploadSettings.hidden = true;
  uploadUnavailable.hidden = true;
  document.querySelector('#upload-panel-name').textContent = destination?.name ?? '';
  uploadStatus.textContent = 'Add files and track their upload progress.';
  const jobs = await api.uploads();
  if (visit !== uploadVisit) return;
  showQueue(jobs);
  if (!destination) {
    showUploadUnavailable('Choose a destination panel', 'Open a panel to start a new upload.');
    return;
  }

  try {
    const options = await api.uploadOptions();
    if (visit !== uploadVisit) return;
    showAlbums(options.albums, destination.id);
    uploadSettings.hidden = options.desktopRegistration === false;
    if (options.desktopRegistration === false) uploadStatus.textContent = 'Files use the panel upload flow and its automatic registration. Enable desktop registration in App settings to edit details during uploads.';
    uploadOptions.hidden = false;
  } catch (error) {
    if (visit === uploadVisit) showUploadUnavailable('Uploads unavailable', formatError(error));
  }
}

function runCommand(command) {
  if (command === 'settings-menu') return run(status, null, () => api.settingsMenu());
  if (command === 'settings' || command === 'unlock') return void showAppSettingsPage();
  if (command === 'view') return run(status, null, () => api.viewMenu());
  if (command === 'theme') return run(status, null, () => api.themeMenu());
  if (appState?.locked) return void showAppSettingsPage();
  if (openingPanel) return;
  if (command === 'panels') return run(status, null, async () => {
    await api.close();
    display(await api.list());
  });
  if (command === 'signout') return run(status, null, async () => display(await api.signOut()));
  if (command === 'uploads') return run(uploadStatus, null, showUploads);
  if (command === 'return') return run(status, null, async () => {
    showDirectory();
    await api.showPanel(true);
  });
}

signIn.onclick = () => run(status, signIn, async () => {
  status.textContent = 'Complete sign-in in your browser.';
  showInitialDirectory(await api.signIn());
});
refreshPanels.onclick = () => run(status, refreshPanels, async () => display(await api.list()));
panelFilter.addEventListener('input', filterPanels);
document.querySelector('#choose-panel').onclick = () => runCommand('panels');
api.onCommand(runCommand);
api.onZoom(scale => document.documentElement.style.setProperty('--workspace-zoom', scale));
for (const button of toolbar.querySelectorAll('button')) {
  button.onclick = () => runCommand(button.dataset.command);
}
for (const [id, folders] of [['files', false], ['folders', true]]) {
  const button = document.querySelector('#' + id);
  button.onclick = () => run(uploadStatus, button, async () => showQueue(await api.addUploads({
    folders,
    hidden: hiddenMedia.checked,
    tags: tags.value.split(',').map(value => value.trim()).filter(Boolean),
    albums: chosenAlbums(),
  })));
}
api.onUploads(jobs => { if (!uploadPage.hidden) showQueue(jobs); });
api.onDirectory(display);
api.onProcessor(() => undefined);
const settingsPage = document.querySelector('#settings-page');
const lockPage = document.querySelector('#app-lock-page');
const settingsStatus = document.querySelector('#settings-status');
const lockStatus = document.querySelector('#lock-status');
const field = id => document.querySelector('#'+id);
function clearSecurityFields() {
  for (const id of ['current-app-password','current-app-code','new-app-password','confirm-app-password','new-authenticator-code','unlock-password','unlock-code','unlock-recovery']) field(id).value = '';
  field('app-authenticator-secret').textContent = '';
  field('app-authenticator-form').hidden = true;
  field('app-recovery-code').textContent = '';
  field('app-recovery-output').hidden = true;
}
function renderAppState(state) {
  const canProcess = state.canProcess ?? appState?.canProcess ?? false;
  const { recovery: _recovery, ...publicState } = state;
  appState = { ...publicState, canProcess };
  document.body.dataset.appLocked = String(state.locked);
  field('keep-sessions').checked = state.retainSessions;
  field('app-register').checked = state.autoRegister;
  field('app-processor').checked = state.processorEnabled;
  field('app-processor').disabled = !canProcess && !state.processorEnabled;
  field('lock-on-launch').checked = state.lockOnLaunch;
  field('reauth-days').value = state.reauthDays;
  field('idle-minutes').value = state.idleMinutes;
  field('current-password-field').hidden = !state.lockEnabled;
  field('current-code-field').hidden = !state.authenticatorEnabled;
  field('unlock-code-field').hidden = !state.authenticatorEnabled;
  field('unlock-code').required = state.authenticatorEnabled;
  field('disable-app-lock').hidden = !state.lockEnabled;
  field('setup-app-authenticator').hidden = !state.lockEnabled;
  field('remove-app-authenticator').hidden = !state.authenticatorEnabled;
  field('setup-app-authenticator').textContent = state.authenticatorEnabled ? 'Replace authenticator' : 'Set up authenticator';
  field('lock-app-now').hidden = !state.lockEnabled;
  if (state.locked) { uploadVisit++; clearSecurityFields(); settingsPage.hidden = true; lockPage.hidden = false; directoryPage.hidden = true; uploadPage.hidden = true; field('unlock-password').focus(); }
}
async function showAppSettingsPage() {
  uploadVisit++;
  renderAppState(await api.appState());
  directoryPage.hidden = true; uploadPage.hidden = true;
  settingsPage.hidden = appState.locked; lockPage.hidden = !appState.locked;
  if (!appState.locked) setCurrentPage('settings-menu');
}
async function restoreWorkspace() {
  clearSecurityFields(); settingsPage.hidden = true; lockPage.hidden = true;
  const hasPanel = await api.closeSettings();
  if (hasPanel && activePanel) { showDirectory(); await api.showPanel(true); }
  else await showInitialDirectory(await api.list());
}
field('close-settings').onclick = () => run(settingsStatus, field('close-settings'), restoreWorkspace);
for (const [id, key] of [['keep-sessions','retainSessions'],['app-register','autoRegister'],['app-processor','processorEnabled'],['lock-on-launch','lockOnLaunch'],['reauth-days','reauthDays'],['idle-minutes','idleMinutes']]) {
  const input = field(id);
  input.onchange = () => run(settingsStatus, input, async () => {
    try { renderAppState(await api.preferences({ [key]: input.type === 'checkbox' ? input.checked : Number(input.value) })); settingsStatus.textContent = 'Settings saved.'; }
    catch (error) { renderAppState(appState); throw error; }
  });
}
field('app-password-form').onsubmit = event => {
  event.preventDefault();
  void run(settingsStatus, event.submitter, async () => {
    const state = await api.setAppPassword({ currentPassword: field('current-app-password').value, currentCode: field('current-app-code').value,
      password: field('new-app-password').value, confirmPassword: field('confirm-app-password').value });
    clearSecurityFields(); renderAppState(state);
    field('app-recovery-code').textContent = state.recovery;
    field('app-recovery-output').hidden = false;
    settingsStatus.textContent = 'App password saved. Save the recovery code below.';
  });
};
field('recovery-saved').onclick = () => { field('app-recovery-code').textContent = ''; field('app-recovery-output').hidden = true; };
field('disable-app-lock').onclick = event => run(settingsStatus, event.currentTarget, async () => {
  renderAppState(await api.disableAppLock(field('current-app-password').value,field('current-app-code').value)); clearSecurityFields(); settingsStatus.textContent = 'App lock disabled.';
});
field('setup-app-authenticator').onclick = event => run(settingsStatus, event.currentTarget, async () => {
  const setup = await api.beginAuthenticator(field('current-app-password').value,field('current-app-code').value);
  field('current-app-password').value = ''; field('current-app-code').value = '';
  field('app-authenticator-secret').textContent = setup.secret;
  field('app-authenticator-form').hidden = false; field('new-authenticator-code').focus();
  settingsStatus.textContent = 'Add the setup key to your authenticator, then enter its code.';
});
field('remove-app-authenticator').onclick = event => run(settingsStatus, event.currentTarget, async () => {
  renderAppState(await api.disableAuthenticator(field('current-app-password').value,field('current-app-code').value));
  clearSecurityFields(); settingsStatus.textContent = 'App authenticator removed. Password lock remains enabled.';
});
field('app-authenticator-form').onsubmit = event => {
  event.preventDefault();
  void run(settingsStatus, event.submitter, async () => {
    renderAppState(await api.confirmAuthenticator(field('new-authenticator-code').value)); clearSecurityFields(); settingsStatus.textContent = 'Authenticator enabled for this app.';
  });
};
field('lock-app-now').onclick = event => run(settingsStatus, event.currentTarget, async () => { await api.lock(); renderAppState(await api.appState()); });
field('app-unlock-form').onsubmit = event => {
  event.preventDefault();
  void run(lockStatus, event.submitter, async () => {
    renderAppState(await api.unlock(field('unlock-password').value,field('unlock-code').value)); lockStatus.textContent = ''; await restoreWorkspace();
  });
};
field('app-recover-form').onsubmit = event => {
  event.preventDefault();
  void run(lockStatus, event.submitter, async () => {
    renderAppState(await api.recover(field('unlock-recovery').value)); lockStatus.textContent = ''; await restoreWorkspace();
  });
};
api.onAppState(state => renderAppState(state));
run(status, null, async () => { renderAppState(await api.appState()); if (!appState.locked) await showInitialDirectory(await api.list()); });
