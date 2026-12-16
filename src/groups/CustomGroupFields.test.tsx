import { act, render, screen, waitFor } from '@testing-library/react';
import CustomGroupFields from './CustomGroupFields';
import { getCustomGroupChoicesAction } from './actions';
import { isFormValid } from '@/media/form';

const mockGroups = [{ id: 'custom-project', label: 'Projects', source: 'custom', scope: 'both' }];
jest.mock('camelcase-keys', () => ({ __esModule: true, default: (value: unknown) => value }));
jest.mock('@/utility/nanoid', () => ({ generateMediaNanoid: () => '100000000001' }));
jest.mock('./GroupProvider', () => ({ useGroups: () => ({ groups: mockGroups }) }));
jest.mock('./actions', () => ({ getCustomGroupChoicesAction: jest.fn() }));
jest.mock('@/components/FieldsetWithStatus', () => function FieldsetFixture({ value, error }: { value: string, error?: string }) {
  return <div><span data-testid="selection">{value}</span>{error && <span role="alert">{error}</span>}</div>;
});

it('keeps invalid selections visible for correction and does not refetch choices on every edit', async () => {
  jest.mocked(getCustomGroupChoicesAction).mockResolvedValue({});
  const view = render(<CustomGroupFields value='{"custom-project":["Travel"]}' mediaType="photo" onChange={() => {}} />);
  await waitFor(() => expect(getCustomGroupChoicesAction).toHaveBeenCalledTimes(1));
  await act(async () => {});
  view.rerender(<CustomGroupFields value='{"custom-project":["Travel","bad/path"]}' mediaType="photo" onChange={() => {}} />);
  expect(screen.getByTestId('selection').textContent).toBe('Travel, bad/path');
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(getCustomGroupChoicesAction).toHaveBeenCalledTimes(1);
});

it('blocks an invalid custom value before a media form can submit', () => {
  const base = { title: 'A photo', url: 'https://storage.test/photo.jpg', extension: 'jpg',
    mediaType: 'photo', aspectRatio: '1.5', takenAt: '2026-12-16T12:00:00Z', takenAtNaive: '2026-12-16 12:00:00' };
  expect(isFormValid({ ...base, customGroups: '{"custom-project":["Travel"]}' })).toBe(true);
  expect(isFormValid({ ...base, customGroups: '{"custom-project":["bad/path"]}' })).toBe(false);
});
