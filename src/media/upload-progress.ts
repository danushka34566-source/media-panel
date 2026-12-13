export type ProgressItem = {
  id: string; batchId: string; bytes: number; progress: number;
  active: boolean; attention: boolean; completedAt?: number;
};

export function aggregateUploadProgress(items: ProgressItem[], now = Date.now()) {
  const batches = new Set(items.filter(item => item.active || item.attention ||
    (item.completedAt && now - item.completedAt < 8000)).map(item => item.batchId));
  const visible = items.filter(item => batches.has(item.batchId));
  const total = visible.reduce((sum, item) => sum + Math.max(1, item.bytes), 0);
  const loaded = visible.reduce((sum, item) => sum + Math.max(1, item.bytes) *
    Math.max(0, Math.min(1, item.progress)), 0);
  return {
    visible: visible.length > 0, count: visible.length,
    active: visible.some(item => item.active), attention: visible.some(item => item.attention),
    percent: total ? Math.floor(100 * loaded / total) : 0,
  };
}
