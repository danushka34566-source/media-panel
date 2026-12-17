import 'server-only';
import { query } from '@/platforms/postgres';
import { createStore, redact, buildHashes, type StoredConfiguration } from '../../configuration/store.cjs';
import catalog from '../../configuration/catalog.cjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getApplicationSettings } from '@/app/application-settings';

export const panelConfiguration = createStore(query);
export async function configurationView(row?: StoredConfiguration) {
  const saved = row ?? await panelConfiguration.read();
  const application = await getApplicationSettings();
  const effective = { ...saved.settings };
  for (const field of catalog.filter(item => item.applicationKey)) effective[field.key] =
    application[field.applicationKey as keyof typeof application] ? '1' : '0';
  let built: Record<string, string> = {};
  try { built = JSON.parse(await readFile(path.join(process.cwd(), '.next/panel-configuration.json'), 'utf8')).hashes ?? {}; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const hashes = buildHashes(effective);
  return { ...redact(saved), pendingBuild: catalog.filter(field => (!field.managed || field.trackBuild) && field.build && hashes[field.key] !== built[field.key])
    .map(field => field.key) };
}
