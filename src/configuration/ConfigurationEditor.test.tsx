import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConfigurationEditor, { type ConfigurationView } from './ConfigurationEditor';
import { saveConfigurationAction } from './actions';
import { redact, seedValues } from '../../configuration/store.cjs';
jest.mock('./actions', () => ({ saveConfigurationAction: jest.fn(), checkConfigurationConnectionsAction: jest.fn() }));
const initial = (): ConfigurationView => ({ ...redact({ revision: 3, completed_at: null,
  settings: seedValues({ RESEND_API_KEY: 'do-not-render-private-key', RESEND_FROM_EMAIL: 'Library <library@example.test>' }) }), pendingBuild: [] });
it('shows provider fields without sending saved credentials back to the browser', async () => {
  const value = initial();
  jest.mocked(saveConfigurationAction).mockResolvedValue({ configuration: { ...value, revision: 4 } });
  const view = render(<ConfigurationEditor initial={value} />);
  fireEvent.click(screen.getByRole('button', { name: 'Email' }));
  expect((screen.getByLabelText('Resend API key') as HTMLInputElement).value).toBe('');
  expect(view.container.innerHTML).not.toContain('do-not-render-private-key');
  fireEvent.change(screen.getByLabelText('Sender address'), { target: { value: 'New <new@example.test>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveConfigurationAction).toHaveBeenCalledWith(3,
    { RESEND_FROM_EMAIL: 'New <new@example.test>' }, [], false));
  expect(await screen.findByText('Settings saved. Runtime changes are active.')).toBeTruthy();
  expect(screen.queryByLabelText('Pending build changes')).toBeNull();
});
it('lists only pending build changes and keeps a stale edit available for review', async () => {
  const value = { ...initial(), pendingBuild: ['NEXT_PUBLIC_META_TITLE'] };
  jest.mocked(saveConfigurationAction).mockResolvedValue({ error: 'Configuration changed in another session. Reload before saving.' });
  render(<ConfigurationEditor initial={value} />);
  expect(screen.getByText('Rebuild & redeploy required')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Site title'), { target: { value: 'My library' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect((screen.getByLabelText('Site title') as HTMLInputElement).value).toBe('My library');
  expect(screen.getByRole('button', { name: 'Reload settings' })).toBeTruthy();
});
it('edits GitHub using the shared masked form without a second panel URL', async () => {
  const values = seedValues({ GITHUB_CLIENT_ID: 'configured-client', GITHUB_CLIENT_SECRET: 'private-saved-github-secret' });
  const first = { ...redact({ revision: 2, completed_at: null, settings: values }), pendingBuild: ['NEXT_PUBLIC_META_TITLE'] };
  jest.mocked(saveConfigurationAction).mockResolvedValue({ configuration: { ...first, revision: 3 } });
  const view = render(<ConfigurationEditor initial={first} fieldKeys={['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']} />);
  expect((screen.getByLabelText('GitHub client ID') as HTMLInputElement).value).toBe('configured-client');
  expect((screen.getByLabelText('GitHub client secret') as HTMLInputElement).value).toBe('');
  expect(view.container.innerHTML).not.toContain('private-saved-github-secret');
  expect(screen.queryByLabelText('Worker panel URL')).toBeNull();
  expect(screen.queryByLabelText('Pending build changes')).toBeNull();
  fireEvent.change(screen.getByLabelText('GitHub client ID'), { target: { value: 'updated-client' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveConfigurationAction).toHaveBeenCalledWith(2, { GITHUB_CLIENT_ID: 'updated-client' }, [], false));
});
