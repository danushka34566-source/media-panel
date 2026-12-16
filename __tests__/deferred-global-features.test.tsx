import { act, render, screen } from '@testing-library/react';
import { INITIAL_UPLOAD_STATE } from '@/admin/upload';
import { AppStateContext, type AppStateContextType } from '@/app/AppState';
import DeferredGlobalFeatures from '@/app/DeferredGlobalFeatures';

jest.mock('../src/cmdk/DeferredCommandK', () => () => null);
jest.mock('../src/media/GlobalMediaUpload', () => () => null);
jest.mock('../src/share/ShareModals', () => function ShareModal() {
  return <div>Share dialog</div>;
});


it('mounts the share dialog only after their open requests', async () => {
  const page = (state: Partial<AppStateContextType> = {}) =>
    <AppStateContext.Provider value={{ uploadState: INITIAL_UPLOAD_STATE, ...state }}>
      <DeferredGlobalFeatures onLastUpload={async () => {}} />
    </AppStateContext.Provider>;
  const view = render(page());
  await act(async () => {});
  expect(screen.queryByText('Share dialog')).toBeNull();

  view.rerender(page({ shareModalProps: {} }));
  await screen.findByText('Share dialog');

});
