import usePreviewSourceRecovery from '@/media/usePreviewSourceRecovery';
import { GRID_PREVIEW_USER_GESTURE_EVENT } from '@/media/smart-preview-rows';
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

  it.each(['touchstart', 'pointerenter'])('retries an already-selected failed card on a fresh %s', type => {
    const card = document.createElement('a');
    document.body.append(card);
    const ref = { current: card };
    const { result, unmount } = renderHook(() => usePreviewSourceRecovery('preview.mp4', true, ref));
    try {
      act(() => result.current.onFatalError());
      act(() => jest.advanceTimersByTime(15_000));
      act(() => result.current.onFatalError());
      act(() => jest.advanceTimersByTime(30_000));
      expect(result.current.failed).toBe(true);
      act(() => card.dispatchEvent(new Event(type)));
      expect(result.current.failed).toBe(false);
    } finally { unmount(); card.remove(); }
  });

  it('retries a selected failed card when it reenters the viewport', () => {
    const previous = global.IntersectionObserver;
    let notify: IntersectionObserverCallback | undefined;
    const disconnect = jest.fn();
    global.IntersectionObserver = jest.fn((callback: IntersectionObserverCallback) => {
      notify = callback;
      return { observe: jest.fn(), disconnect };
    }) as unknown as typeof IntersectionObserver;
    const card = document.createElement('a');
    const { result, unmount } = renderHook(() => usePreviewSourceRecovery('preview.mp4', true, { current: card }));
    try {
      act(() => result.current.onFatalError());
      const report = (isIntersecting: boolean) => act(() => notify?.(
        [{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));
      report(false); report(true);
      expect(result.current.failed).toBe(false);
    } finally { unmount(); global.IntersectionObserver = previous; }
    expect(disconnect).toHaveBeenCalled();
  });

  it('retries every failed member of the selected rows on their next gesture, excluding other cards', () => {
    const cards = ['a', 'b', 'unselected'].map(id => {
      const card = document.createElement('a');
      card.dataset.previewId = id;
      return card;
    });
    const hooks = cards.map(card => renderHook(() => usePreviewSourceRecovery(
      `https://drive.example/storage/library/${card.dataset.previewId}-preview.mp4`,
      true, { current: card },
    )));
    try {
      act(() => hooks.forEach(hook => hook.result.current.onFatalError()));
      act(() => jest.advanceTimersByTime(15_000));
      const sources = hooks.map(hook => hook.result.current.src);
      act(() => hooks.forEach(hook => hook.result.current.onFatalError()));
      act(() => jest.advanceTimersByTime(30_000));
      expect(hooks.every(hook => hook.result.current.failed)).toBe(true);
      act(() => window.dispatchEvent(new CustomEvent(GRID_PREVIEW_USER_GESTURE_EVENT, {
        detail: { activeIds: ['a', 'b'] },
      })));
      expect(hooks.map(hook => hook.result.current.failed)).toEqual([false, false, true]);
      expect(hooks[0].result.current.src).not.toBe(sources[0]);
      expect(hooks[1].result.current.src).not.toBe(sources[1]);
      expect(hooks[2].result.current.src).toBe(sources[2]);
    } finally { hooks.forEach(hook => hook.unmount()); }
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
