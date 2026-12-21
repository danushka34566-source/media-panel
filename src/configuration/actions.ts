'use server';
import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { configurationView, panelConfiguration } from './server';
import { revalidatePath } from 'next/cache';
import { testDatabaseConnection } from '@/platforms/postgres';
import { testStorageConnection } from '@/platforms/storage';
import { storageAvailability } from './private-runtime';
import { isConfigurationError } from '../../configuration/store.cjs';

export async function saveConfigurationAction(revision: number, updates: Record<string, string>, clearSecrets: string[] = [], complete = false) {
  return runAuthenticatedAdminServerAction(async () => {
    try {
      const saved = await panelConfiguration.save(revision, updates, clearSecrets, complete);
      if ('PANEL_HEADER_GLASS_ENABLED' in updates || 'PANEL_MEDIA_REFERENCE_CODES_ENABLED' in updates) revalidatePath('/', 'layout');
      revalidatePath('/admin/settings');
      revalidatePath('/admin/settings/setup');
      revalidatePath('/admin/workers');
      if (Object.keys(updates).some(key => key.startsWith('GITHUB_'))) {
        const { notifyProcessingWork } = await import('@/processing/github/notify');
        notifyProcessingWork();
      }
      return { configuration: await configurationView(saved) };
    } catch (error) {
      // Validation errors are safe; don't forward database/driver details.
      return { error: isConfigurationError(error)
        ? error.message : 'Could not save configuration. Check the database connection and try again.' };
    }
  }, 'manage-configuration');
}

export async function checkConfigurationConnectionsAction() {
  return runAuthenticatedAdminServerAction(async () => {
    const available = await storageAvailability();
    const check = async (enabled: boolean, read: () => Promise<unknown>) => {
      if (!enabled) return 'Not configured';
      try { await read(); return 'Connected'; } catch { return 'Connection failed'; }
    };
    const [database, drive, r2] = await Promise.all([
      check(true, testDatabaseConnection), check(available.drive, () => testStorageConnection('drive')),
      check(available.r2, () => testStorageConnection('cloudflare-r2')),
    ]);
    return { Database: database, Drive: drive, 'Cloudflare R2': r2 };
  }, 'manage-configuration');
}
