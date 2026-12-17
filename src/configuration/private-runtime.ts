// Storage helpers are shared with browser upload code. Inject their server-only
// credential reader at startup instead of bundling the database driver/client.
type PrivateRuntime = typeof globalThis & {
  __mediaPanelConfigurationReader?: () => Promise<Record<string, string>>;
};
import { HAS_DRIVE_STORAGE_CLIENT, HAS_CLOUDFLARE_R2_STORAGE_CLIENT } from '@/app/config';

export async function storageAvailability() {
  const values = await privateRuntimeSettings();
  return {
    drive: HAS_DRIVE_STORAGE_CLIENT && Boolean(values.DRIVE_STORAGE_API_KEY),
    r2: HAS_CLOUDFLARE_R2_STORAGE_CLIENT && Boolean(values.CLOUDFLARE_R2_ACCESS_KEY && values.CLOUDFLARE_R2_SECRET_ACCESS_KEY),
  };
}
export async function privateRuntimeSettings(): Promise<Record<string, string | undefined>> {
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') throw new Error('Private configuration is server-only');
  const read = (globalThis as PrivateRuntime).__mediaPanelConfigurationReader;
  if (read) return read();
  if (process.env.NODE_ENV === 'test') return process.env;
  throw new Error('Private configuration has not initialized');
}
