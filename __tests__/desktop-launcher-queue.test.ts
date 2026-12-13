import { readFileSync } from 'node:fs';

type Upload = {
  id: string;
  name: string;
  panel: string;
  status: string;
  progress?: number;
  error?: string;
  mediaId?: string;
};

const markup = readFileSync('desktop/launcher.html', 'utf8');
const script = readFileSync('desktop/launcher.js', 'utf8');

const uploading = {
  id: 'transfer', name: 'First.mp4', panel: 'Library',
  status: 'Transferring', progress: 10,
};
const paused = {
  id: 'paused', name: 'Second.mp4', panel: 'Library',
  status: 'Paused', error: 'Connection interrupted',
};

function launcherQueue() {
  document.body.innerHTML = new DOMParser()
    .parseFromString(markup, 'text/html').body.innerHTML;
  const load = new Function(
    'document', 'window', 'CSS', script + '\nreturn showQueue;',
  );
  const showQueue = load(document, {
    nileframe: {
      list: async () => ({ signedIn: true, panels: [] }),
      onCommand() {},
      onZoom() {},
      onUploads() {},
      onDirectory() {},
      onProcessor() {},
      onAppState() {},
      appState: async () => ({ locked: false, autoRegister: true }),
    },
  }, { escape: (value: string) => value }) as (jobs: Upload[]) => void;
  const queue = document.querySelector('#queue')!;
  return { showQueue, queue };
}

it('updates progress in place and preserves keyboard focus', async () => {
  const { showQueue, queue } = launcherQueue();
  await Promise.resolve();
  showQueue([uploading, paused]);
  const transfer = queue.firstElementChild!;
  const retry = queue.querySelector<HTMLButtonElement>('[data-action=Retry]')!;
  const progress = transfer.querySelector('progress')!;
  retry.focus();

  const mutations = new MutationObserver(() => {});
  mutations.observe(queue, { childList: true });
  showQueue([{ ...uploading, progress: 60 }, { ...paused }]);
  expect(queue.firstElementChild).toBe(transfer);
  expect(transfer.querySelector('progress')).toBe(progress);
  expect(progress.value).toBe(60);
  const badge = transfer.querySelector('.badge');
  expect(badge?.textContent).toBe('Transferring 60%');
  expect(document.activeElement).toBe(retry);
  expect(mutations.takeRecords()).toHaveLength(0);
  mutations.disconnect();
});

it('updates job actions and removes completed rows', async () => {
  const { showQueue, queue } = launcherQueue();
  await Promise.resolve();
  showQueue([paused, uploading]);
  const cancel = queue.querySelector<HTMLButtonElement>(
    '[data-action=Cancel]',
  )!;
  cancel.focus();
  showQueue([{ ...paused, status: 'Queued', error: undefined }, uploading]);
  expect(queue.querySelector('.queue-error')).toBeNull();
  expect(queue.querySelector('[data-action=Retry]')).toBeNull();
  expect(document.activeElement).toBe(
    queue.querySelector('[data-action=Cancel]'),
  );

  showQueue([{ ...uploading, status: 'Awaiting registration' }]);
  expect(queue.children).toHaveLength(1);
  expect(queue.querySelector('[data-action=Register]')).not.toBeNull();
  expect(queue.querySelector('progress')).toBeNull();

  showQueue([]);
  expect(queue.children).toHaveLength(0);
  const empty = document.querySelector<HTMLElement>('#queue-empty');
  expect(empty?.hidden).toBe(false);
  const count = document.querySelector<HTMLElement>('#queue-count');
  expect(count?.hidden).toBe(true);
});
