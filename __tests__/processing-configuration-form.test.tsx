beforeAll(() => { if (!window.PointerEvent) { Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true }); } });
import { fireEvent, render, screen } from '@testing-library/react';
import ProcessingConfigurationForm from '@/admin/config/ProcessingConfigurationForm';
import { PROCESSING_SETTINGS_DEFAULTS } from '@/processing/settings-schema';

jest.mock('../src/processing/settings-actions', () => ({
  saveProcessingSettingsAction: jest.fn(),
}));

it('requires processor registration before allowing processor-only mode', () => {
  render(<ProcessingConfigurationForm settings={PROCESSING_SETTINGS_DEFAULTS} />);

  fireEvent.click(screen.getAllByRole('button', { name: 'Advanced' })[1]);
  const needed = screen.getByRole<HTMLInputElement>('switch', {
    name: 'Processor registration',
  });
  expect(screen.queryByRole('switch', { name: 'Processor-only registration' })).toBeNull();
  fireEvent.click(needed);
  const dependent = screen.getByRole<HTMLInputElement>('switch', { name: 'Processor-only registration' });
  fireEvent.click(dependent);
  expect(dependent.getAttribute('aria-checked')).toBe('true');

  fireEvent.click(needed);
  expect(screen.queryByRole('switch', { name: 'Processor-only registration' })).toBeNull();
});
