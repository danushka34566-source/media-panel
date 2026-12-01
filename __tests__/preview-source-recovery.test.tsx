import usePreviewSourceRecovery from '@/media/usePreviewSourceRecovery';
import { act, renderHook } from '@testing-library/react';

describe('preview source recovery', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('reopens a failed selected preview once without repeatedly mounting a broken source', () => {
    const { result } = renderHook(() => usePreviewSourceRecovery('preview.mp4', true));
    act(() => result.current.onFatalError());
    expect(result.current.failed).toBe(true);
    act(() => jest.advanceTimersByTime(15_000));
    expect(result.current.failed).toBe(false);

    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(30_000));
    expect(result.current.failed).toBe(true);
    act(() => window.dispatchEvent(new Event('online')));
    expect(result.current.failed).toBe(false);
  });

  it('lets a new selection retry a failed prewarm immediately', () => {
    const { result, rerender } = renderHook(
      (requested: boolean) => usePreviewSourceRecovery('preview.mp4', requested),
      { initialProps: false },
    );
    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(30_000));
    expect(result.current.failed).toBe(true);
    rerender(true);
    expect(result.current.failed).toBe(false);
  });

  it('restores the cooldown retry after playback succeeds', () => {
    const { result } = renderHook(() => usePreviewSourceRecovery('preview.mp4', true));
    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(15_000));
    act(() => result.current.onPlaying());
    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(15_000));
    expect(result.current.failed).toBe(false);
  });

  it('fetches a new Drive redirect after a failed preview', () => {
    const source = 'https://drive.example/storage/library/folder/item-preview.mp4';
    const { result, rerender } = renderHook(
      (src: string) => usePreviewSourceRecovery(src, true),
      { initialProps: source },
    );
    expect(result.current.src).toBe(source);

    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(15_000));
    const retry = new URL(result.current.src!);
    expect(retry.pathname).toBe(new URL(source).pathname);
    expect(retry.searchParams.get('previewRetry')).toBeTruthy();
    expect(result.current.failed).toBe(false);

    act(() => result.current.onFatalError());
    act(() => window.dispatchEvent(new Event('online')));
    expect(result.current.src).not.toBe(retry.href);

    const next = source.replace('item-preview', 'next-preview');
    rerender(next);
    expect(result.current.src).toBe(next);
  });

  it('preserves a signed preview URL exactly when retrying', () => {
    const signed = 'https://example.test/storage/library/item-preview.mp4?X-Amz-Signature=test';
    const { result } = renderHook(() => usePreviewSourceRecovery(signed, true));
    act(() => result.current.onFatalError());
    act(() => jest.advanceTimersByTime(15_000));
    expect(result.current.src).toBe(signed);
    expect(result.current.failed).toBe(false);
  });
});
