beforeAll(() => { if (!window.PointerEvent) { Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true }); } });
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProcessingConfigurationForm from '@/admin/config/ProcessingConfigurationForm';
import { PROCESSING_SETTINGS_DEFAULTS } from '@/processing/settings-schema';
import { saveProcessingSettingsAction } from '@/processing/settings-actions';

jest.mock('../src/processing/settings-actions', () => ({ saveProcessingSettingsAction: jest.fn() }));
const connections = { hasProcessorSecret: true, hasOrchestratorSecret: true,
  orchestratorBaseUrl: 'https://worker.example.com', usingEnvironmentFallback: false };
beforeEach(() => jest.mocked(saveProcessingSettingsAction).mockReset().mockResolvedValue({ saved: true }));

it('hides setup and advanced controls when separate services are disabled', () => {
  render(<ProcessingConfigurationForm settings={{ ...PROCESSING_SETTINGS_DEFAULTS,
    separateWorkerEnabled: false, videoProcessingEnabled: false }} connectionSettings={connections} />);
  expect(screen.queryByRole('button', { name: 'Edit setup' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Advanced' })).toBeNull();
  expect(screen.getByText('This panel coordinates scanning, registration and recovery.')).toBeTruthy();
});

it('disables the processor without leaving processor-only registration enabled', async () => {
  render(<ProcessingConfigurationForm settings={{ ...PROCESSING_SETTINGS_DEFAULTS,
    processorRegistrationEnabled: true, processorOnlyRegistration: true }} connectionSettings={connections} />);
  fireEvent.click(screen.getByRole('switch', { name: 'Backend processor' }));
  await waitFor(() => expect(saveProcessingSettingsAction).toHaveBeenCalledTimes(1));
  const data = jest.mocked(saveProcessingSettingsAction).mock.calls[0][1];
  expect(data.has('videoProcessingEnabled')).toBe(false);
  expect(data.has('processorRegistrationEnabled')).toBe(false);
  expect(data.has('processorOnlyRegistration')).toBe(false);
  expect(data.get('registrationEnabled')).toBe('true');
  expect(data.get('orchestratorEnabled')).toBe('true');
  expect(data.has('orchestratorBaseUrl')).toBe(false);
});

it('keeps hidden settings and secrets while editing a setup dialog', async () => {
  render(<ProcessingConfigurationForm settings={{ ...PROCESSING_SETTINGS_DEFAULTS, registerBatchSize: 17 }} connectionSettings={connections} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit setup' })[0]);
  expect(await screen.findByRole('dialog')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Worker URL'), { target: { value: 'https://new.example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveProcessingSettingsAction).toHaveBeenCalledTimes(1));
  const data = jest.mocked(saveProcessingSettingsAction).mock.calls[0][1];
  expect(data.get('orchestratorBaseUrl')).toBe('https://new.example.com');
  expect(data.get('orchestratorSharedSecret')).toBe('');
  expect(data.has('processorSharedSecret')).toBe(false);
  expect(data.get('registerBatchSize')).toBe('17');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('keeps the dialog and current configuration when saving fails', async () => {
  jest.mocked(saveProcessingSettingsAction).mockResolvedValue({ error: 'Invalid worker URL' });
  render(<ProcessingConfigurationForm settings={{ ...PROCESSING_SETTINGS_DEFAULTS }} connectionSettings={connections} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Advanced' })[0]);
  fireEvent.change(await screen.findByLabelText('Registration batch size'), { target: { value: '8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Invalid worker URL', { selector: '[role="alert"]' });
  expect(screen.getByRole('dialog')).toBeTruthy();
  await waitFor(() => expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect((await screen.findByRole('switch', { name: 'Separate backend orchestrator' })).getAttribute('aria-checked')).toBe('true');
});
