jest.mock('../src/app/path', () => ({
  doesPathOfferSort: (pathname: string) =>
    pathname === '/' ||
    pathname.startsWith('/grid') ||
    pathname.startsWith('/full'),
  PARAM_SORT_ORDER_ASCENDING: 'ascending',
  PARAM_SORT_ORDER_DESCENDING: 'descending',
  PARAM_SORT_TYPE_COLOR: 'chromatic',
  PARAM_SORT_TYPE_SHUFFLE: 'shuffle',
  PARAM_SORT_TYPE_TAKEN_AT: 'taken-at',
  PARAM_SORT_TYPE_UPLOADED_AT: 'uploaded-at',
  PATH_FULL_INFERRED: '/full',
  PATH_GRID_INFERRED: '/',
}));

jest.mock('../src/app/config', () => ({
  GRID_HOMEPAGE_ENABLED: true,
  USER_DEFAULT_SORT_BY: 'takenAt',
  USER_DEFAULT_SORT_WITH_PRIORITY: false,
}));

import {
  getFeedSortByFromPath,
  getPathForSortBy,
  getSortStateFromPath,
  hasExplicitMediaSort,
} from '../src/media/sort/path';
import { isShuffleSeed } from '../src/media/sort';
import { getShuffleSeed } from '../src/media/sort/shuffle';

jest.mock('next/server', () => ({ connection: jest.fn(async () => undefined) }));

describe('media sort paths', () => {
  it('distinguishes bare preference routes from explicit sort routes', () => {
    expect(hasExplicitMediaSort('/grid')).toBe(false);
    expect(hasExplicitMediaSort('/full')).toBe(false);
    expect(hasExplicitMediaSort('/grid/taken-at/descending')).toBe(true);
    expect(hasExplicitMediaSort('/full/uploaded-at/ascending')).toBe(true);
    expect(hasExplicitMediaSort('/tag/example/media-id')).toBe(false);
  });

  it('keeps all four date sort choices explicit for account persistence', () => {
    expect(getPathForSortBy('/grid', 'createdAt', {
      select: 'true', tag: ['some value', 'other'],
    })).toBe('/grid/uploaded-at/descending?select=true&tag=some+value&tag=other');
    expect(getPathForSortBy('/grid', 'takenAt')).toBe(
      '/grid/taken-at/descending',
    );
    expect(getPathForSortBy('/grid', 'takenAtAsc')).toBe(
      '/grid/taken-at/ascending',
    );
    expect(getPathForSortBy('/full', 'createdAt')).toBe(
      '/full/uploaded-at/descending',
    );
    expect(getPathForSortBy('/full', 'createdAtAsc')).toBe(
      '/full/uploaded-at/ascending',
    );
  });

  it('keeps the selected order across grid, full, and detail links', () => {
    expect(getFeedSortByFromPath('/grid/uploaded-at/ascending'))
      .toBe('createdAtAsc');
    expect(getFeedSortByFromPath('/full/uploaded-at/ascending'))
      .toBe('createdAtAsc');
    expect(getFeedSortByFromPath('/tag/example/media-id')).toBeUndefined();

    const state = getSortStateFromPath('/grid/uploaded-at/ascending', {
      sort: { newestFirst: 'Newest', oldestFirst: 'Oldest' },
    } as any);
    expect(state.pathFull).toBe('/full/uploaded-at/ascending');
    expect(state.pathGrid).toBe('/grid/uploaded-at/ascending');
  });

  it('keeps Shuffle selected when switching views and gives date controls an exit', () => {
    const path = getPathForSortBy('/grid', 'shuffle');
    expect(path).toBe('/grid/shuffle/descending');
    const state = getSortStateFromPath(path, { sort: {} } as any);
    expect(state.isShuffle).toBe(true);
    expect(state.pathFull).toBe('/full/shuffle/descending');
    expect(state.pathAscending).toBe('/grid/taken-at/ascending');
    expect(getSortStateFromPath('/media-id', { sort: {} } as any, 'shuffle').pathGrid)
      .toBe('/grid/shuffle/descending');
    expect(getSortStateFromPath('/search', { sort: {} } as any).pathFull).toBe('/full');
  });

  it('generates a fresh seed and preserves a valid navigation seed', async () => {
    const seed = await getShuffleSeed('shuffle');
    const nextSeed = await getShuffleSeed('shuffle');
    expect(isShuffleSeed(seed)).toBe(true);
    expect(isShuffleSeed(nextSeed)).toBe(true);
    expect(nextSeed).not.toBe(seed);
    await expect(getShuffleSeed('shuffle', seed)).resolves.toBe(seed);
    await expect(getShuffleSeed('createdAt', seed)).resolves.toBeUndefined();
    expect(isShuffleSeed(seed + '\n')).toBe(false);
  });
});
