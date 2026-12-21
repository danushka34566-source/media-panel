'use server';

import { revalidatePath } from 'next/cache';
import { PATH_ADMIN_SETTINGS } from '@/app/path';
import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { parseProcessingSettings } from './settings-schema';
import { ensureProcessingSettingsTable, saveProcessingSettings } from './settings';
import { saveProcessingConnectionSettings } from './connection-settings';
import { withPostgresTransaction, type query } from '@/platforms/postgres';

export type ProcessingSettingsActionState = {
  saved?: boolean
  error?: string
};

export const saveProcessingSettingsAction = async (
  _state: ProcessingSettingsActionState,
  formData: FormData,
): Promise<ProcessingSettingsActionState> =>
  runAuthenticatedAdminServerAction(async () => {
    try {
      const values: Record<string, unknown> = Object.fromEntries(
        formData.entries(),
      );
      values.orchestratorEnabled = formData.has('orchestratorEnabled');
      values.separateWorkerEnabled = formData.has('separateWorkerEnabled');
      values.registrationEnabled = formData.has('registrationEnabled');
      values.processorRegistrationEnabled = formData.has('processorRegistrationEnabled');
      values.processorOnlyRegistration = formData.has('processorOnlyRegistration');
      values.videoProcessingEnabled = formData.has('videoProcessingEnabled');
      const settings = parseProcessingSettings(values);
      const orchestratorBaseUrl = formData.get('orchestratorBaseUrl');
      const orchestratorSharedSecret = formData.get('orchestratorSharedSecret');
      const processorSharedSecret = formData.get('processorSharedSecret');
      await ensureProcessingSettingsTable();
      await withPostgresTransaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock($1, $2)', [-15472407, 1]);
        const expected = formData.get('expectedSettings');
        if (expected !== null) {
          if (typeof expected !== 'string' || expected.length > 16_000) {
            throw new Error('Invalid configuration snapshot');
          }
          const { rows } = await client.query<{ key: string, value: string }>(
            'SELECT key, value FROM processing_configuration',
          );
          const current = parseProcessingSettings(Object.fromEntries(rows.map(row => [row.key, row.value])));
          if (JSON.stringify(current) !== JSON.stringify(parseProcessingSettings(JSON.parse(expected)))) {
            throw new Error('Settings changed in another session. Reload before saving.');
          }
        }
        const execute: typeof query = (statement, parameters = []) => client.query(statement, parameters);
        await saveProcessingSettings(settings, execute);
        await saveProcessingConnectionSettings({
          orchestratorBaseUrl: typeof orchestratorBaseUrl === 'string'
            ? orchestratorBaseUrl
            : undefined,
          // Empty password fields intentionally preserve the current secret.
          orchestratorSharedSecret: typeof orchestratorSharedSecret === 'string' &&
          orchestratorSharedSecret.trim()
            ? orchestratorSharedSecret
            : undefined,
          processorSharedSecret: typeof processorSharedSecret === 'string' &&
          processorSharedSecret.trim()
            ? processorSharedSecret
            : undefined,
        }, execute);
      });
      revalidatePath(PATH_ADMIN_SETTINGS);
      revalidatePath('/admin/workers');
      return { saved: true };
    } catch (error) {
      return {
        error: error instanceof Error
          ? error.message
          : 'Unable to save settings',
      };
    }
  }, 'manage-configuration');
