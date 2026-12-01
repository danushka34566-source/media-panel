import { act, fireEvent, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import MediaGrid from '@/media/MediaGrid';
import type AnimateItems from '@/components/AnimateItems';
import type { Media } from '@/media';

jest.mock('../src/app/config', () => ({ GRID_ASPECT_RATIO: 1 }));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({ videoPreviewMode: 'smart' }) }));
jest.mock('../src/components', () => ({ GRID_GAP_CLASSNAME: '' }));
jest.mock('../src/components/SelectTileOverlay', () => () => null);
jest.mock('../src/admin/select/SelectMediaState', () => ({ useSelectMediaState: () => ({}) }));
jest.mock('../src/admin/select/SelectMediaProvider', () => ({ DATA_KEY_MEDIA_GRID: 'data-grid' }));
jest.mock('../src/media/PersonalFavoriteButton', () => () => null);
jest.mock('../src/media/MediaMedium', () => ({
  __esModule: true,
  default: ({ photo, autoPreviewEnabled, previewStartupPriority, preloadVideoPreview }: {
    photo: Media
    autoPreviewEnabled: boolean
    previewStartupPriority: boolean
    preloadVideoPreview: boolean
  }) => <span
    data-testid={photo.id}
    data-playing={autoPreviewEnabled}
    data-focused={previewStartupPriority}
    data-preload={preloadVideoPreview}
  />,
}));
jest.mock('../src/components/AnimateItems', () => ({
  __esModule: true,
  default: ({ items, itemKeys, onPointerDown, onPointerMove, onPointerOver, onPointerLeave }:
    ComponentProps<typeof AnimateItems>) => <div {...{
      onPointerDown, onPointerMove, onPointerOver, onPointerLeave,
    }}>
    {items.map((item, index) => <div key={itemKeys?.[index]}>{item}</div>)}
  </div>,
}));

const media = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }) as Media);
const nextFrame = () => act(() => { jest.advanceTimersByTime(20); });

describe('grid Smart preview input', () => {
  const hitTest = jest.fn();
  const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  beforeEach(() => {
    jest.useFakeTimers();
    hitTest.mockReset();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hitTest });
  });
  afterEach(() => {
    if (originalHitTest) { Object.defineProperty(document, 'elementFromPoint', originalHitTest); }
    else { Reflect.deleteProperty(document, 'elementFromPoint'); }
    jest.useRealTimers();
  });

  const setup = () => {
    const view = render(<MediaGrid photos={media} />);
    const cards = media.map(({ id }, index) => {
      const tile = view.getByTestId(id);
      Object.defineProperty(tile.parentElement!.parentElement, 'offsetTop', { value: index * 100 });
      return tile;
    });
    const playing = () => cards.filter(card => card.dataset.playing === 'true')
      .map(card => card.dataset.testid);
    return { cards, playing };
  };

  it('activates the hovered row without a scroll or pointer move', () => {
    const { cards, playing } = setup();
    const hover = new MouseEvent('pointerover', { bubbles: true });
    Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
    fireEvent(cards[2], hover);
    nextFrame();
    expect(playing()).toEqual(['c']);
    expect(cards[2].dataset.focused).toBe('true');

    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual(['d']);
  });

  it('updates on a touch swipe and keeps the selected rows during scroll', () => {
    const { cards, playing } = setup();
    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual([]);

    hitTest.mockReturnValue(cards[1]);
    fireEvent.touchStart(cards[1], { touches: [{ clientX: 10, clientY: 100 }] });
    nextFrame();
    expect(playing()).toEqual(['a', 'b', 'c']);

    fireEvent.pointerCancel(cards[1]);
    hitTest.mockReturnValue(cards[2]);
    fireEvent.touchMove(cards[1], { touches: [{ clientX: 10, clientY: 200 }] });
    nextFrame();
    expect(playing()).toEqual(['b', 'c', 'd']);
    expect(cards[2].dataset.focused).toBe('true');
    expect(cards[2].dataset.preload).toBe('false');

    fireEvent.touchEnd(cards[1]);
    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual(['b', 'c', 'd']);
    expect(cards[2].dataset.focused).toBe('true');

    fireEvent.touchStart(cards[3], { touches: [{ clientX: 10, clientY: 300 }] });
    nextFrame();
    expect(playing()).toEqual(['c', 'd', 'e']);
  });
});
