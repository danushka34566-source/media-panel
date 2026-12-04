const MAX_ACTIVE_PROBES = 3;
const PROBE_TIMEOUT_MS = 5_000;
const pendingProbes = new Set<() => void>();
let activeProbes = 0;

const startPendingProbes = () => {
  for (const start of pendingProbes) {
    if (activeProbes >= MAX_ACTIVE_PROBES) { return; }
    pendingProbes.delete(start);
    start();
  }
};

export const queueVisibleImageProbe = (
  src: string,
  canStart: () => boolean,
  onLoad: () => void,
) => {
  let image: HTMLImageElement | undefined;
  let timeout: number | undefined;
  const clear = () => {
    if (!image) { return; }
    window.clearTimeout(timeout);
    image.onload = null;
    image.onerror = null;
    if (!image.complete) { image.removeAttribute('src'); }
    image = undefined;
    activeProbes--;
    startPendingProbes();
  };
  const start = () => {
    if (!canStart()) { return; }
    activeProbes++;
    image = new window.Image();
    image.fetchPriority = 'high';
    image.onload = () => {
      clear();
      onLoad();
    };
    image.onerror = clear;
    timeout = window.setTimeout(clear, PROBE_TIMEOUT_MS);
    image.src = src;
  };
  pendingProbes.add(start);
  startPendingProbes();

  return () => {
    pendingProbes.delete(start);
    clear();
  };
};
