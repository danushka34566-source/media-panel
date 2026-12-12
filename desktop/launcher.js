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
const autoRegister = document.querySelector('#auto-register');
const localProcessor = document.querySelector('#local-processor');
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
      old.processorStatus !== job.processorStatus || Boolean(old.mediaId) !== Boolean(job.mediaId)) {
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

function display({ signedIn, panels: entries }) {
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
  pageTitle.textContent = signedIn ? 'My Panels' : 'Sign in to Nileframe';
  const available = entries.filter(panel => !panel.requiresLink).length;
  status.textContent = signedIn
    ? available === 1 ? '1 panel ready to open.' :
      available ? available + ' panels ready to open.' :
        entries.length ? 'Link an account to open its panel.' : 'Your connected Media Panels.'
    : 'Sign in to see the Media Panels you can access.';
  if (!signedIn) {
    showQueue([]);
    albumPanelId = undefined;
    albums.replaceChildren();
    tags.value = '';
    hiddenMedia.checked = false;
    autoRegister.checked = true;
    localProcessor.checked = false;
  }
  showDirectory();
}

function showInitialDirectory(state) {
  display(state);
  const index = state.panels.findIndex(panel => panel.id === state.startupPanelId && !panel.requiresLink);
  panels.querySelectorAll('article button')[index]?.click();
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
    localProcessor.checked = options.processorEnabled;
    showAlbums(options.albums, destination.id);
    uploadSettings.hidden = false;
    uploadOptions.hidden = false;
  } catch (error) {
    if (visit === uploadVisit) showUploadUnavailable('Uploads unavailable', formatError(error));
  }
}

function runCommand(command) {
  if (command === 'view') return run(status, null, () => api.viewMenu());
  if (command === 'theme') return run(status, null, () => api.themeMenu());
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
    autoRegister: autoRegister.checked,
    tags: tags.value.split(',').map(value => value.trim()).filter(Boolean),
    albums: chosenAlbums(),
  })));
}
api.onUploads(jobs => { if (!uploadPage.hidden) showQueue(jobs); });
api.onDirectory(display);
api.onProcessor(enabled => { localProcessor.checked = enabled; });
localProcessor.onchange = () => {
  const requested = localProcessor.checked;
  void run(uploadStatus, localProcessor, async () => {
    try { localProcessor.checked = await api.setProcessor(requested); }
    catch (error) {
      localProcessor.checked = !requested;
      throw error;
    }
  });
};
run(status, null, async () => showInitialDirectory(await api.list()));
