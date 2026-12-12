import { act, render, waitFor } from '@testing-library/react';
import ShuffleGridPreload from '../src/media/ShuffleGridPreload';
import { SHUFFLE_GRID_PRELOAD, SHUFFLE_RELOAD_PENDING } from '../src/media/sort/reload';

const hints = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="fetch"]')];
afterEach(() => {
  document.documentElement.removeAttribute(SHUFFLE_RELOAD_PENDING);
  hints().forEach(link => link.remove());
});

it('starts one metadata preload on a client navigation and reuses it on rerender', () => {
  const href = '/api/media/grid-page?client-navigation';
  const content = <div data-shuffle-feed="client-seed"><ShuffleGridPreload href={href} shuffleSeed="client-seed" /></div>;
  const view = render(content, { reactStrictMode: true });
  view.rerender(content);
  expect(hints()).toHaveLength(1);
  expect(hints()[0].href).toBe(new URL(href, document.baseURI).href);
  expect(hints()[0].getAttribute('fetchpriority')).toBe('low');
});

it('does not duplicate a preload already created by the document parser', () => {
  const href = '/api/media/grid-page?parser-preload';
  const link = document.createElement('link');
  link.rel = 'preload'; link.setAttribute('as', 'fetch'); link.href = href;
  document.head.appendChild(link);
  render(<div data-shuffle-feed="parser-seed"><ShuffleGridPreload href={href} shuffleSeed="parser-seed" /></div>);
  expect(hints()).toHaveLength(1);
  expect(hints()[0]).toBe(link);
});

it('waits for the fresh feed and never loads the old cursor after a pending reload', async () => {
  const root = document.documentElement;
  root.setAttribute(SHUFFLE_RELOAD_PENDING, 'grid');
  const content = (seed: string) => <div data-shuffle-feed={seed}>
    <ShuffleGridPreload href={`/api/media/grid-page?reload-${seed}`} shuffleSeed={seed} />
  </div>;
  const view = render(content('old-seed'));
  expect(hints()).toHaveLength(0);
  view.rerender(content('fresh-seed'));
  act(() => { root.removeAttribute(SHUFFLE_RELOAD_PENDING); });
  await waitFor(() => expect(hints()).toHaveLength(1));
  expect(hints()[0].href).toContain('reload-fresh-seed');
  expect(hints().some(link => link.href.includes('reload-old-seed'))).toBe(false);
});

it('releases a waiting observer when the feed unmounts', async () => {
  document.documentElement.setAttribute(SHUFFLE_RELOAD_PENDING, 'grid');
  const view = render(<div data-shuffle-feed="unmounted-seed">
    <ShuffleGridPreload href="/api/media/grid-page?unmounted" shuffleSeed="unmounted-seed" />
  </div>);
  view.unmount();
  await act(async () => { document.documentElement.removeAttribute(SHUFFLE_RELOAD_PENDING); });
  expect(hints()).toHaveLength(0);
});

it('deduplicates synchronous document preloads across repeated stream insertions', () => {
  const prior = Object.getOwnPropertyDescriptor(document, 'currentScript');
  const script = document.createElement('script');
  script.setAttribute('data-grid-next-page', '/api/media/grid-page?stream');
  Object.defineProperty(document, 'currentScript', { configurable: true, value: script });
  try {
    new Function(SHUFFLE_GRID_PRELOAD)();
    new Function(SHUFFLE_GRID_PRELOAD)();
    expect(hints()).toHaveLength(1);
  } finally {
    if (prior) Object.defineProperty(document, 'currentScript', prior);
    else Reflect.deleteProperty(document, 'currentScript');
  }
});
