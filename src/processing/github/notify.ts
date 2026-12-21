import 'server-only';
import { after } from 'next/server';

// A wakeup accelerates durable reconciliation; the scheduler remains the
// recovery mechanism if the host ends this response/background invocation.
export function notifyProcessingWork() {
  if (process.env.NILEFRAME_IS_BUILD === '1' || !process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET) return;
  const wake = async () => {
    const { wakeManagedWorkers } = await import('./pool');
    await wakeManagedWorkers().catch(() => undefined);
  };
  try { after(wake); } catch { void wake().catch(() => undefined); }
}
