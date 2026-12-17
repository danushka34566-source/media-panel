import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import GroupSettings from './GroupSettings';
import { BUILTIN_GROUPS } from '.';
import { saveGroupsAction } from './actions';
jest.mock('./actions', () => ({ saveGroupsAction: jest.fn() }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
beforeAll(() => { if (!window.PointerEvent) Object.defineProperty(window, 'PointerEvent', { value: window.MouseEvent, configurable: true }); });
beforeEach(() => jest.mocked(saveGroupsAction).mockReset().mockImplementation(async catalog => ({ catalog: { ...catalog, revision: catalog.revision + 1 } })));
it('locks built-in identity and allows independent media availability', async () => {
  render(<GroupSettings initialCatalog={{ revision: 0, groups: BUILTIN_GROUPS }} />);
  expect(screen.queryByRole('button', { name: 'Remove Tags' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tags' }));
  expect(((await screen.findByLabelText('Name')) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Videos', pressed: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));
  await waitFor(() => expect(saveGroupsAction).toHaveBeenCalledTimes(1));
  expect(jest.mocked(saveGroupsAction).mock.calls[0][0].groups.find(group => group.id === 'tags'))
    .toMatchObject({ label: 'Tags', scope: 'photo', enabled: true, removed: false });
});
it('keeps custom group identity controls available', async () => {
  render(<GroupSettings initialCatalog={{ revision: 0, groups: [...BUILTIN_GROUPS, {
    id: 'custom-test', slug: 'test', label: 'Test', source: 'custom', enabled: true, removed: false, scope: 'both',
  }] }} />);
  expect(screen.getByRole('button', { name: 'Remove Test' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Test' }));
  expect(((await screen.findByLabelText('Name')) as HTMLInputElement).disabled).toBe(false);
});
