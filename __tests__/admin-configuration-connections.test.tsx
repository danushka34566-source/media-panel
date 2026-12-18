import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { testConnectionsAction } from '@/admin/actions';
import AdminAppConfigurationServer
  from '@/admin/config/AdminAppConfigurationServer';
import { configurationView } from '@/configuration/server';
import { saveConfigurationAction } from '@/configuration/actions';
import { redact, seedValues } from '../configuration/store.cjs';

const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
jest.mock('../src/app/config', () => ({
  APP_CONFIGURATION: {
    hasDatabase: true,
    postgresProvider: 'neon',
    hasDriveStorage: true,
    hasCloudflareR2Storage: false,
    currentStorage: 'drive',
    hasRedisStorage: true,
    isAiTextGenerationEnabled: true,
    hasLocationServices: true,
    hasAuthSecret: true,
    categoryVisibility: [],
    socialKeys: [],
    pageScriptUrls: [],
  },
}));
jest.mock('../src/app/path', () => ({
  PATH_ADMIN_CONFIGURATION: '/admin/configuration',
  PATH_FEED_JSON: '/feed.json',
  PATH_RSS_XML: '/rss.xml',
}));
jest.mock('../src/category', () => ({
  CATEGORY_KEYS: [],
  DEFAULT_CATEGORY_KEYS: [],
}));

jest.mock('../src/admin/actions', () => ({ testConnectionsAction: jest.fn() }));
jest.mock('../src/configuration/server', () => ({ configurationView: jest.fn() }));
jest.mock('../src/configuration/actions', () => ({ saveConfigurationAction: jest.fn(), checkConfigurationConnectionsAction: jest.fn() }));
jest.mock('../src/configuration/private-runtime', () => ({ storageAvailability: async () => ({ drive: true, r2: false }) }));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
jest.mock('../src/utility/useElementHeight', () => () => undefined);
jest.mock('../src/utility/useVisibility', () => () => {});
jest.mock('../src/utility/usePrefersReducedMotion', () => () => true);
jest.mock('../src/processing/settings', () => ({
  getProcessingSettings: async () => ({}),
}));
jest.mock('../src/processing/connection-settings', () => ({
  getProcessingConnectionSettingsResolution: async () => ({
    stored: {},
    effective: {},
    usingEnvironmentFallback: false,
  }),
}));
jest.mock('../src/auth/site-access', () => ({
  getSiteAccessSettings: async () => ({}),
}));
jest.mock('../src/app/application-settings', () => ({
  getApplicationSettings: async () => ({}),
}));
jest.mock('../src/admin/config/ProcessingConfigurationForm', () => () => null);
jest.mock('../src/admin/config/SiteAccessConfigurationForm', () => () => null);
jest.mock('../src/admin/config/StaticOptimizationForm', () => () => null);
jest.mock('../src/app/SecretGenerator', () => () => null);
jest.mock('../src/groups/server', () => ({ getGroupCatalog: async () => undefined }));
jest.mock('../src/groups/GroupSettings', () => () => null);

const configurationFixture = () => ({ ...redact({ revision: 3, completed_at: null,
  settings: seedValues({ RESEND_API_KEY: 'private-fixture-key' }) }), pendingBuild: [] as string[] });
beforeEach(() => {
  jest.mocked(configurationView).mockResolvedValue(configurationFixture());
  jest.mocked(saveConfigurationAction).mockReset();
});

it('shows unknown connections after probe failure and retries', async () => {
  jest.mocked(testConnectionsAction)
    .mockRejectedValueOnce(new Error('private connection details'))
    .mockResolvedValueOnce({
      databaseError: '',
      driveStorageError: 'Storage connection timed out',
      cloudflareR2StorageError: '',
    });
  const props = { secret: 'local-test' };
  const { rerender } = render(await AdminAppConfigurationServer(props));

  expect(screen.getByRole('alert').textContent).toContain(
    'Unable to check connections. Connection statuses are unknown.',
  );
  expect(screen.getByText('Neon Postgres: connection status unknown'))
    .toBeTruthy();
  expect(screen.getByText('Drive: connection status unknown')).toBeTruthy();
  expect(screen.queryByText(/: connected$/)).toBeNull();
  expect(screen.queryByText('private connection details')).toBeNull();

  const retry = { name: 'Retry connection checks' };
  fireEvent.click(screen.getByRole('button', retry));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  rerender(await AdminAppConfigurationServer(props));

  expect(testConnectionsAction).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Neon Postgres: connected')).toBeTruthy();
  expect(screen.getByText('Drive: connection failed')).toBeTruthy();
  expect(screen.queryByRole('button', retry)).toBeNull();
});

it('keeps the checklist section flow and edits only the selected row in a dialog', async () => {
  jest.mocked(testConnectionsAction).mockResolvedValue({ databaseError: '', driveStorageError: '', cloudflareR2StorageError: '' });
  const saved = configurationFixture();
  saved.revision = 4;
  saved.values.NEXT_PUBLIC_META_TITLE = 'Updated title';
  saved.pendingBuild = ['NEXT_PUBLIC_META_TITLE'];
  jest.mocked(saveConfigurationAction).mockResolvedValue({ configuration: saved });
  render(await AdminAppConfigurationServer());
  expect(document.getElementById('storage')).toBeTruthy();
  expect(document.getElementById('content')).toBeTruthy();
  expect(document.getElementById('performance')).toBeTruthy();
  expect(screen.queryByRole('navigation', { name: 'Configuration sections' })).toBeNull();
  expect(screen.queryByLabelText('Site title')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Site title' }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit Site title' });
  expect(within(dialog).queryByLabelText('Drive bucket')).toBeNull();
  fireEvent.change(within(dialog).getByLabelText('Site title'), { target: { value: 'Updated title' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveConfigurationAction).toHaveBeenCalledWith(3,
    { NEXT_PUBLIC_META_TITLE: 'Updated title' }, [], false));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('1 saved setting needs a rebuild and redeployment.')).toBeTruthy();
});

it('keeps saved credentials masked in the email management dialog', async () => {
  jest.mocked(testConnectionsAction).mockResolvedValue({ databaseError: '', driveStorageError: '', cloudflareR2StorageError: '' });
  const view = render(await AdminAppConfigurationServer());
  fireEvent.click(screen.getByRole('button', { name: 'Manage Email delivery' }));
  const dialog = await screen.findByRole('dialog', { name: 'Email delivery' });
  expect((within(dialog).getByLabelText('Resend API key') as HTMLInputElement).value).toBe('');
  expect(view.container.innerHTML).not.toContain('private-fixture-key');
  expect(within(dialog).queryByRole('navigation')).toBeNull();
});

it('starts reopened dialogs at the latest revision after finishing setup and saving another edit', async () => {
  jest.mocked(testConnectionsAction).mockResolvedValue({ databaseError: '', driveStorageError: '', cloudflareR2StorageError: '' });
  const completed = { ...configurationFixture(), revision: 4, completed: true };
  const edited = { ...completed, revision: 5, values: { ...completed.values, RESEND_FROM_EMAIL: 'One <one@example.test>' } };
  let finish!: (value: { configuration: typeof completed }) => void;
  jest.mocked(saveConfigurationAction)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ configuration: edited })
    .mockResolvedValueOnce({ configuration: { ...edited, revision: 6 } });
  render(await AdminAppConfigurationServer());
  fireEvent.click(screen.getByRole('button', { name: 'Finish configuration' }));
  await waitFor(() => expect(saveConfigurationAction).toHaveBeenCalledWith(3, {}, [], true));
  const email = screen.getByRole('button', { name: 'Manage Email delivery' });
  expect((email as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Edit Site title' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(email);
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => { finish({ configuration: completed }); });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Finish configuration' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Manage Email delivery' }));
  let dialog = await screen.findByRole('dialog', { name: 'Email delivery' });
  fireEvent.change(within(dialog).getByLabelText('Sender address'), { target: { value: 'One <one@example.test>' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Manage Email delivery' }));
  dialog = await screen.findByRole('dialog', { name: 'Email delivery' });
  fireEvent.change(within(dialog).getByLabelText('Sender address'), { target: { value: 'Two <two@example.test>' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveConfigurationAction).toHaveBeenLastCalledWith(5,
    { RESEND_FROM_EMAIL: 'Two <two@example.test>' }, [], false));
});
