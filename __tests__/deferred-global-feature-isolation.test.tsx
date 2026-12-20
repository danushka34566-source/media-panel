import { act, fireEvent, render, screen } from '@testing-library/react';
import { Suspense, useState } from 'react';
import DeferredGlobalFeatures from '../src/app/DeferredGlobalFeatures';
import DeferredAdminBatchEditPanel from '../src/admin/select/DeferredAdminBatchEditPanel';

const mockAppState = jest.fn(() => ({
  shareModalProps: undefined as object | undefined,
  setShareModalProps: jest.fn(),
}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => mockAppState() }));
jest.mock('../src/cmdk/DeferredCommandK', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/utility/useOnPathChange', () => ({ __esModule: true, default: jest.fn() }));
const mockSelectState = jest.fn(() => ({ isSelectingMedia: false }));
jest.mock('../src/admin/select/SelectMediaState', () => ({ useSelectMediaState: () => mockSelectState() }));
jest.mock('../src/admin/select/actions', () => ({
  getAdminBatchEditOptionsAction: jest.fn(async () => ({})),
}));
jest.mock('next/dynamic', () => {
  const React = jest.requireActual('react');
  // Match this installed Next version: dynamic() only adds a boundary when
  // loading or ssr:false is supplied. Hold the chunk pending throughout.
  return (_loader: unknown, options?: { loading?: () => null }) => {
    const Lazy = React.lazy(() => new Promise(() => {}));
    return function PendingFeature() {
      return options?.loading
        ? <React.Suspense fallback={options.loading()}><Lazy /></React.Suspense>
        : <Lazy />;
    };
  };
});

function InteractivePage() {
  const [selection, setSelection] = useState(0);
  return <Suspense fallback={<span>Whole page pending</span>}>
    <button onClick={() => setSelection(value => value + 1)}>Selection {selection}</button>
    <DeferredGlobalFeatures onLastUpload={async () => {}} />
    <DeferredAdminBatchEditPanel />
  </Suspense>;
}

describe('deferred global feature isolation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockAppState.mockReturnValue({ shareModalProps: undefined, setShareModalProps: jest.fn() });
    mockSelectState.mockReturnValue({ isSelectingMedia: false });
  });
  afterEach(() => jest.useRealTimers());

  it('keeps page updates interactive while the background uploader chunk is pending', () => {
    render(<InteractivePage />);
    act(() => jest.advanceTimersByTime(1500));
    expect(screen.queryByText('Whole page pending')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Selection 0' }));
    expect(screen.getByRole('button', { name: 'Selection 1' })).toBeTruthy();
  });

  it('keeps the page interactive while a requested share dialog chunk is pending', () => {
    mockAppState.mockReturnValue({ shareModalProps: {}, setShareModalProps: jest.fn() });
    render(<InteractivePage />);
    expect(screen.queryByText('Whole page pending')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Selection 0' }));
    expect(screen.getByRole('button', { name: 'Selection 1' })).toBeTruthy();
  });

  it('keeps page updates interactive while batch editing tools load', async () => {
    mockSelectState.mockReturnValue({ isSelectingMedia: true });
    await act(async () => { render(<InteractivePage />); });
    expect(screen.queryByText('Whole page pending')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Selection 0' }));
    expect(screen.getByRole('button', { name: 'Selection 1' })).toBeTruthy();
  });
});
