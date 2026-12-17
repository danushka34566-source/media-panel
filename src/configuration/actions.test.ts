/** @jest-environment node */
import { saveConfigurationAction } from './actions';
import { panelConfiguration } from './server';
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
beforeEach(() => { mockAllowed = true; jest.mocked(panelConfiguration.save).mockReset(); });
it('requires configuration permission before reaching the store', async () => {
  mockAllowed = false;
  await expect(saveConfigurationAction(0, {})).rejects.toThrow('Unauthorized');
  expect(panelConfiguration.save).not.toHaveBeenCalled();
});
it('does not forward provider or database errors even if their message looks like validation', async () => {
  jest.mocked(panelConfiguration.save).mockRejectedValue(new Error('Invalid password: private-database-details'));
  expect(await saveConfigurationAction(0, {})).toEqual({ error: 'Could not save configuration. Check the database connection and try again.' });
});
