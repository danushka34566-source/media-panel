import { fireEvent, render } from '@testing-library/react';
import type { ReactNode, Ref } from 'react';
import MediaMedium from '@/media/MediaMedium';
import type { Media } from '@/media';

jest.mock('next/navigation', () => ({
  usePathname: () => '/grid',
  useRouter: () => ({ prefetch: jest.fn() }),
}));
jest.mock('../src/app/path', () => ({ pathForMedia: () => '/video' }));
jest.mock('../src/media/sort/path', () => ({ getFeedSortByFromPath: () => undefined }));
jest.mock('../src/media', () => ({
  altTextForMedia: () => 'Video poster',
  getMediaAspectRatio: () => 1,
  getMediaPosterUrl: () => '/poster.jpg',
  getMediaPreviewUrl: () => '/preview.mp4',
  isVideoMedia: () => true,
}));
jest.mock('../src/components/image/ImageMedium', () => () => <span>Poster</span>);
jest.mock('../src/components/LinkWithStatus', () => ({
  __esModule: true,
  default: ({ children, ref }: {
    children: (props: { isLoading: boolean }) => ReactNode
    ref: Ref<HTMLAnchorElement>
  }) => <a href="/video" ref={ref}>{children({ isLoading: false })}</a>,
}));
const mockPreload = jest.fn(() => ({ shouldLoad: true, isInRange: true }));
jest.mock('../src/media/useMediaPreload', () => () => mockPreload());
jest.mock('../src/media/useMediaScrollRestoration', () => ({ rememberMediaScrollPosition: jest.fn() }));
jest.mock('../src/media/color/MediaColors', () => () => null);

it('shows row feedback and starts muted playback before the first frame', () => {
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ top: 100, bottom: 200, left: 0, right: 100, width: 100, height: 100 } as DOMRect);
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const photo = { id: 'video' } as Media;
  const card = (selected: boolean) => <MediaMedium
    photo={photo}
    autoPreviewEnabled={selected}
    smartPreviewSelected={selected}
    previewStartupPriority={selected}
    previewGroupId="test-grid"
    sequencePreviewStartup
  />;
  try {
    const { container, rerender } = render(card(false));
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('[data-media-preview-selected]')).toBeNull();

    rerender(card(true));
    const video = container.querySelector('video')!;
    expect(container.querySelector('[data-media-preview-selected]')).not.toBeNull();
    expect(video.controls).toBe(false);
    expect(video.muted).toBe(true);
    expect(play).toHaveBeenCalled();
    expect(video.classList.contains('opacity-0')).toBe(true);

    fireEvent.loadedData(video);
    expect(video.classList.contains('opacity-0')).toBe(true);
    fireEvent.playing(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
  } finally {
    bounds.mockRestore();
    play.mockRestore();
  }
});

it('keeps a deep card lightweight and can start a newly selected preview immediately', () => {
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false });
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ top: 100, bottom: 200, left: 0, right: 100, width: 100, height: 100 } as DOMRect);
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const photo = { id: 'deep-video' } as Media;
  try {
    const { container, rerender } = render(<MediaMedium
      photo={photo} deferOffscreenMedia autoPreviewEnabled={false}
    />);
    const link = container.querySelector('a');
    expect(link?.childElementCount).toBe(0);
    expect(play).not.toHaveBeenCalled();

    rerender(<MediaMedium photo={photo} deferOffscreenMedia smartPreviewSelected />);
    expect(container.querySelector('a')).toBe(link);
    expect(container.querySelector('video')).not.toBeNull();
    expect(play).toHaveBeenCalled();
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true });
    bounds.mockRestore();
    play.mockRestore();
  }
});
