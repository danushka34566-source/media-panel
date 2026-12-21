/** @jest-environment node */
import { saveConfigurationAction } from './actions';
import { panelConfiguration } from './server';
import { revalidatePath } from 'next/cache';
let mockAllowed = true;
jest.mock('@/auth/server', () => ({ runAuthenticatedAdminServerAction: (run: () => Promise<unknown>, capability: string) => {
  if (!mockAllowed || capability !== 'manage-configuration') throw new Error('Unauthorized');
  return run();
} }));
jest.mock('./server', () => ({ panelConfiguration: { save: jest.fn() }, configurationView: jest.fn() }));
jest.mock('@/platforms/postgres', () => ({ testDatabaseConnection: jest.fn() }));
jest.mock('@/platforms/storage', () => ({ testStorageConnection: jest.fn() }));
jest.mock('./private-runtime', () => ({ storageAvailability: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/processing/github/notify', () => ({ notifyProcessingWork: jest.fn() }));
beforeEach(() => {
  mockAllowed = true;
  jest.mocked(panelConfiguration.save).mockReset();
  jest.mocked(revalidatePath).mockClear();
});
it.each(['1', '0'])('refreshes the shared header after saving glass mode %s', async value => {
  await saveConfigurationAction(3, { PANEL_HEADER_GLASS_ENABLED: value });
  expect(panelConfiguration.save).toHaveBeenCalledWith(3, { PANEL_HEADER_GLASS_ENABLED: value }, [], false);
  expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
});
it('does not invalidate the layout after a rejected glass setting save', async () => {
  jest.mocked(panelConfiguration.save).mockRejectedValue(new Error('write failed'));
  await saveConfigurationAction(3, { PANEL_HEADER_GLASS_ENABLED: '1' });
  expect(revalidatePath).not.toHaveBeenCalled();
});
it('refreshes Workers after saving GitHub OAuth configuration', async () => {
  await saveConfigurationAction(3, { GITHUB_CLIENT_ID: 'fixture-client' });
  expect(revalidatePath).toHaveBeenCalledWith('/admin/workers');
});
it('requires configuration permission before reaching the store', async () => {
  mockAllowed = false;
  await expect(saveConfigurationAction(0, { PANEL_HEADER_GLASS_ENABLED: '0' })).rejects.toThrow('Unauthorized');
  expect(panelConfiguration.save).not.toHaveBeenCalled();
});
it('does not forward provider or database errors even if their message looks like validation', async () => {
  jest.mocked(panelConfiguration.save).mockRejectedValue(new Error('Invalid password: private-database-details'));
  expect(await saveConfigurationAction(0, {})).toEqual({ error: 'Could not save configuration. Check the database connection and try again.' });
});
