import InlineVideoPreview from '@/media/InlineVideoPreview';
import { act, fireEvent, render } from '@testing-library/react';
import { Activity, StrictMode } from 'react';
import {
  VIDEO_PREVIEW_PLAYBACK_ATTRIBUTE, VIDEO_PREVIEW_USER_GESTURE, VIDEO_PREVIEW_VIEWPORT_SETTLED,
} from '@/media/video-preview-events';

describe('inline video preview', () => {
  it('does not restart a revoked native lease while React still reports active playback', async () => {
    jest.useFakeTimers();
    const previous = HTMLMediaElement.prototype.play;
    const play = jest.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.play = play;
    const content = (allowed: boolean) => <div {...{ [VIDEO_PREVIEW_PLAYBACK_ATTRIBUTE]: String(allowed) }}>
      <InlineVideoPreview src="/revoked.mp4" active onError={jest.fn()} />
    </div>;
    const view = render(content(true));
    const video = view.container.querySelector('video')!;
    try {
      play.mockClear();
      view.rerender(content(false));
      fireEvent.pause(video);
      fireEvent.canPlay(video);
      fireEvent(video, new Event(VIDEO_PREVIEW_VIEWPORT_SETTLED));
      await act(async () => { jest.advanceTimersByTime(1000); });
      expect(play).not.toHaveBeenCalled();
      view.rerender(content(true));
      fireEvent(video, new Event(VIDEO_PREVIEW_VIEWPORT_SETTLED));
      expect(play).toHaveBeenCalledTimes(1);
      expect(view.container.querySelector('video')).toBe(video);
    } finally { view.unmount(); HTMLMediaElement.prototype.play = previous; jest.useRealTimers(); }
  });

  it('keeps advancing playback and bounds recovery when a ready unpaused decoder freezes', async () => {
    jest.useFakeTimers();
    const previous = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
    const load = jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    const onError = jest.fn();
    const view = render(<InlineVideoPreview src="/frozen-decoder.mp4" active onError={onError} />);
    const video = view.container.querySelector('video')!;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'paused', { configurable: true, value: false });
    try {
      await act(async () => { await Promise.resolve(); });
      load.mockClear();
      fireEvent.playing(video);
      act(() => { jest.advanceTimersByTime(3900); video.currentTime = 1; jest.advanceTimersByTime(100); });
      expect(load).not.toHaveBeenCalled();
      for (let index = 1; index <= 2; index++) {
        await act(async () => { jest.advanceTimersByTime(4180); });
        expect(load).toHaveBeenCalledTimes(index);
        // A spurious playing event must not reset the frozen-clock budget.
        fireEvent.playing(video);
      }
      await act(async () => { jest.advanceTimersByTime(4000); });
      expect(onError).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(20_000); });
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount(); load.mockRestore(); HTMLMediaElement.prototype.play = previous;
      jest.useRealTimers();
    }
  });

  it.each([VIDEO_PREVIEW_VIEWPORT_SETTLED, VIDEO_PREVIEW_USER_GESTURE])(
    'retries an interrupted active play request without declaring a healthy source broken (%s)', async wakeEvent => {
    jest.useFakeTimers();
    const previous = HTMLMediaElement.prototype.play;
    const play = jest.fn().mockRejectedValue(new DOMException('Scrolling interrupted playback', 'AbortError'));
    HTMLMediaElement.prototype.play = play;
    const onError = jest.fn();
    const view = render(<InlineVideoPreview src="/interrupted.mp4" active onError={onError} />);
    const video = view.container.querySelector('video')!;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    try {
      await act(async () => { await Promise.resolve(); });
      expect(play).toHaveBeenCalledTimes(1);
      for (const delay of [180, 500, 1200, 2500]) {
        await act(async () => { jest.advanceTimersByTime(delay); await Promise.resolve(); });
      }
      expect(play).toHaveBeenCalledTimes(5);
      expect(onError).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(20_000); });
      expect(play).toHaveBeenCalledTimes(5);
      play.mockResolvedValue(undefined);
      fireEvent(video, new Event(wakeEvent));
      expect(play).toHaveBeenCalledTimes(6);
      expect(video.getAttribute('src')).toBe('/interrupted.mp4');
      view.rerender(<InlineVideoPreview src="/interrupted.mp4" active={false} onError={onError} />);
      play.mockClear();
      fireEvent(video, new Event(wakeEvent));
      await act(async () => { jest.advanceTimersByTime(5_000); });
      expect(play).not.toHaveBeenCalled();
    } finally { view.unmount(); HTMLMediaElement.prototype.play = previous; jest.useRealTimers(); }
  });

  it('ignores an old play rejection after its preview was deactivated', async () => {
    jest.useFakeTimers();
    const previous = HTMLMediaElement.prototype.play;
    let rejectPlay: (reason: Error) => void = () => undefined;
    const play = jest.fn(() => new Promise<void>((_, reject) => { rejectPlay = reject; }));
    HTMLMediaElement.prototype.play = play;
    const view = render(<InlineVideoPreview src="/old-request.mp4" active onError={jest.fn()} />);
    try {
      view.rerender(<InlineVideoPreview src="/old-request.mp4" active={false} onError={jest.fn()} />);
      await act(async () => {
        rejectPlay(new DOMException('Intentionally paused', 'AbortError'));
        await Promise.resolve();
        jest.advanceTimersByTime(5_000);
      });
      expect(play).toHaveBeenCalledTimes(1);
    } finally { view.unmount(); HTMLMediaElement.prototype.play = previous; jest.useRealTimers(); }
  });

  it.each([false, true])('recovers a missed playing event only for requested playback (play: %s)', play => {
    const previousPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
    const onPrepared = jest.fn(() => true);
    const onPlaying = jest.fn();
    const view = render(<InlineVideoPreview src="/missed-event.mp4" active={play} play={play}
      onError={jest.fn()} onPrepared={onPrepared} onPlaying={onPlaying} />);
    const video = view.container.querySelector('video')!;
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    Object.defineProperty(video, 'paused', { configurable: true, value: true });
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 0.25 });
    try {
      fireEvent.timeUpdate(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      Object.defineProperty(video, 'paused', { configurable: true, value: false });
      Object.defineProperty(video, 'currentTime', { configurable: true, value: 0 });
      fireEvent.timeUpdate(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      Object.defineProperty(video, 'currentTime', { configurable: true, value: 0.25 });
      fireEvent.timeUpdate(video);
      expect(video.classList.contains('opacity-100')).toBe(play);
      expect(onPrepared).toHaveBeenCalledTimes(play ? 1 : 0);
      fireEvent.timeUpdate(video);
      expect(onPlaying).toHaveBeenCalledTimes(play ? 1 : 0);
    } finally { view.unmount(); HTMLMediaElement.prototype.play = previousPlay; }
  });

  it('releases the decoder when a cached route hides its still-connected video', async () => {
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const load = jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const preview = <InlineVideoPreview src="/preview.mp4" active onError={jest.fn()} />;
    const view = render(<Activity mode="visible">{preview}</Activity>);
    const video = view.container.querySelector('video')!;
    try {
      expect(video.getAttribute('src')).toBe('/preview.mp4');
      await act(async () => view.rerender(<Activity mode="hidden">{preview}</Activity>));
      expect(video.isConnected).toBe(true);
      expect(video.hasAttribute('src')).toBe(false);
      expect(load).toHaveBeenCalled();
      await act(async () => view.rerender(<Activity mode="visible">{preview}</Activity>));
      expect(view.container.querySelector('video')?.getAttribute('src')).toBe('/preview.mp4');
    } finally {
      view.unmount(); load.mockRestore(); pause.mockRestore(); play.mockClear(); play.mockRestore();
    }
  });
  it('repairs a preview once for a wake event burst and cancels on removal', () => {
    jest.useFakeTimers();
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const view = render(<InlineVideoPreview src="/preview.mp4" active onError={jest.fn()} />);
    try {
      expect(play).toHaveBeenCalledTimes(1);
      act(() => {
        window.dispatchEvent(new Event('pageshow'));
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('resume'));
        document.dispatchEvent(new Event('visibilitychange'));
        jest.advanceTimersToNextFrame();
      });
      expect(play).toHaveBeenCalledTimes(2);
      fireEvent(window, new Event('focus'));
      view.unmount();
      act(() => jest.advanceTimersToNextFrame());
      expect(play).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
      play.mockRestore();
      jest.useRealTimers();
    }
  });

  it('keeps the source during a React effect replay and releases it on removal', () => {
    const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const load = jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    try {
      const { container, unmount } = render(<StrictMode>
        <InlineVideoPreview src="/preview.mp4" active={false} onError={jest.fn()} />
      </StrictMode>);
      const video = container.querySelector('video')!;
      expect(video.getAttribute('src')).toBe('/preview.mp4');
      unmount();
      expect(video.hasAttribute('src')).toBe(false);
      expect(load.mock.contexts.filter(element => element === video)).toHaveLength(1);
    } finally {
      pause.mockRestore();
      load.mockRestore();
    }
  });

  it('keeps a warmed video behind its poster until activation', () => {
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
    try {
      const { container, rerender } = render(<InlineVideoPreview
        src="preview.mp4"
        active={false}
        onError={jest.fn()}
      />);
      const video = container.querySelector('video')!;
      fireEvent.loadedData(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      expect(play).not.toHaveBeenCalled();

      rerender(<InlineVideoPreview src="preview.mp4" active onError={jest.fn()} />);
      expect(container.querySelector('video')).toBe(video);
      expect(video.classList.contains('opacity-0')).toBe(true);
      expect(play).toHaveBeenCalledTimes(1);
      fireEvent.playing(video);
      expect(video.classList.contains('opacity-100')).toBe(true);
    } finally {
      play.mockRestore();
      pause.mockRestore();
    }
  });

  it('stays transparent until a frame is ready and keeps it during buffering', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const pauseSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'pause',
    ).mockImplementation(() => undefined);
    const { container, rerender } = render(<div>
      <img src="poster.jpg" alt="Poster" />
      <InlineVideoPreview
        src="preview.mp4"
        active
        onError={jest.fn()}
      />
    </div>);
    const poster = container.querySelector('img')!;
    const video = container.querySelector('video')!;

    expect(poster).not.toBeNull();
    expect(video.classList.contains('opacity-0')).toBe(true);
    expect(video.controls).toBe(false);
    expect(video.autoplay).toBe(false);
    expect(video.defaultMuted && video.muted && video.playsInline).toBe(true);

    fireEvent.loadedData(video);
    fireEvent.canPlay(video);
    expect(video.classList.contains('opacity-0')).toBe(true);
    fireEvent.playing(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
    expect(poster).not.toBeNull();

    fireEvent.waiting(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
    expect(poster).not.toBeNull();

    fireEvent.pause(video);
    expect(video.classList.contains('opacity-100')).toBe(true);

    rerender(<div>
      <img src="poster.jpg" alt="Poster" />
      <InlineVideoPreview
        src="preview.mp4"
        active={false}
        onError={jest.fn()}
      />
    </div>);
    expect(pauseSpy).toHaveBeenCalled();
    expect(video.classList.contains('opacity-0')).toBe(true);
    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it('recovers an unexpected native pause and stays paused when the lease is inactive', async () => {
    jest.useFakeTimers();
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const view = render(<InlineVideoPreview src="/native-loop.mp4" active onError={jest.fn()} />);
    const video = view.container.querySelector('video')!;
    try {
      fireEvent.playing(video);
      play.mockClear();
      fireEvent.pause(video);
      await act(async () => jest.advanceTimersByTime(180));
      expect(play).toHaveBeenCalledTimes(1);
      view.rerender(<InlineVideoPreview src="/native-loop.mp4" active={false} onError={jest.fn()} />);
      play.mockClear();
      fireEvent.pause(video);
      await act(async () => jest.advanceTimersByTime(5_000));
      expect(play).not.toHaveBeenCalled();
    } finally { view.unmount(); play.mockRestore(); jest.useRealTimers(); }
  });

  it('retries a transient play rejection without requiring a page refresh', async () => {
    jest.useFakeTimers();
    let attempts = 0;
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockImplementation(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('mobile resume race'))
        : Promise.resolve();
    });
    const pauseSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'pause',
    ).mockImplementation(() => undefined);

    render(<InlineVideoPreview
      src="preview.mp4"
      active
      onError={jest.fn()}
    />);
    await act(async () => {
      jest.runOnlyPendingTimers();
      await Promise.resolve();
    });
    act(() => { jest.advanceTimersByTime(180); });

    expect(attempts).toBe(2);
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    jest.useRealTimers();
  });

  it('plays a newly decoded queue candidate immediately', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onPrepared={() => true}
      onError={jest.fn()}
    />);

    fireEvent.loadedData(container.querySelector('video')!);
    expect(playSpy).toHaveBeenCalled();
    playSpy.mockRestore();
  });

  it('does not miss activation when canplay arrives without loadeddata', () => {
    const playSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'play',
    ).mockResolvedValue(undefined);
    const onPrepared = jest.fn(() => true);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onPrepared={onPrepared}
      onError={jest.fn()}
    />);

    fireEvent.canPlay(container.querySelector('video')!);
    expect(onPrepared).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalled();
    playSpy.mockRestore();
  });

  it('allows a slow transfer to continue while startup makes progress', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);
    const video = container.querySelector('video')!;

    loadSpy.mockClear();
    act(() => { jest.advanceTimersByTime(5000); });
    fireEvent.progress(video);
    fireEvent.stalled(video);
    act(() => { jest.advanceTimersByTime(12_000); });
    expect(loadSpy).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(180); });
    expect(loadSpy).toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('does not reload a preview that decodes before a scheduled retry', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(HTMLMediaElement.prototype, 'load');
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);
    const video = container.querySelector('video')!;

    loadSpy.mockClear();
    fireEvent.error(video);
    fireEvent.loadedData(video);
    act(() => { jest.advanceTimersByTime(180); });
    expect(loadSpy).not.toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('restarts a decoder that never produces its first frame', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={jest.fn()}
    />);

    loadSpy.mockClear();
    act(() => { jest.advanceTimersByTime(8200); });
    expect(loadSpy).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(12_000 + 180 - 8200); });
    expect(loadSpy).toHaveBeenCalled();

    loadSpy.mockRestore();
    jest.useRealTimers();
  });

  it('releases a permanently broken decoder slot after bounded retries', () => {
    jest.useFakeTimers();
    const loadSpy = jest.spyOn(
      HTMLMediaElement.prototype,
      'load',
    ).mockImplementation(() => undefined);
    const onError = jest.fn();
    const { container } = render(<InlineVideoPreview
      src="preview.mp4"
      active={false}
      onError={onError}
    />);
    const video = container.querySelector('video')!;

    [180, 500, 1200, 2500].forEach(delay => {
      fireEvent.error(video);
      act(() => { jest.advanceTimersByTime(delay); });
    });
    fireEvent.error(video);
    fireEvent.error(video);
    act(() => { jest.advanceTimersByTime(12_000); });
    expect(onError).toHaveBeenCalledTimes(1);

    loadSpy.mockRestore();
    jest.useRealTimers();
  });
});
