import { GET } from '../app/api/media/grid-page/route';
import { type NextRequest } from 'next/server';
import { getGridMetadataPageCached, getMediaPageCached } from '@/media/cache';
import { getGroupCatalog } from '@/groups/server';

jest.mock('../src/groups/server', () => ({ getGroupCatalog: jest.fn() }));

jest.mock('next/server', () => ({
  NextResponse: { json: (body: unknown, init: ResponseInit) => new Response(JSON.stringify(body), init) },
}));
jest.mock('../src/media/cache', () => ({
  getGridMetadataPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
  getMediaPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
}));
jest.mock('../src/media', () => ({ GRID_METADATA_PAGE_SIZE: 864 }));

function request(view: string, limit: number, encoding = 'identity') {
  const url = new URL('https://media.test/api/media/grid-page');
  url.search = new URLSearchParams({ view, page: JSON.stringify({
    offset: 24, limit, sortBy: 'takenAt', hidden: 'include', excludeFromFeeds: false,
  }) }).toString();
  return { nextUrl: url, headers: new Headers({ 'Accept-Encoding': encoding }) } as NextRequest;
}

it('serves Full cards with the regular feed visibility rules and bounded batches', async () => {
  const response = await GET(request('full', 2));
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getMediaPageCached).toHaveBeenCalledWith(expect.objectContaining({
    offset: 24, limit: 2, sortBy: 'takenAt', hidden: 'exclude', excludeFromFeeds: true,
  }));
  expect((await GET(request('full', 864))).status).toBe(400);
  expect(getMediaPageCached).toHaveBeenCalledTimes(1);
});

it('keeps the grid projection and rejects unknown views', async () => {
  expect((await GET(request('grid', 864))).status).toBe(200);
  expect((await GET(request('other', 2))).status).toBe(400);
  expect(getGridMetadataPageCached).toHaveBeenCalledWith(expect.objectContaining({ limit: 864, hidden: 'exclude' }));
});

it.each([
  'br, gzip',
  'br, *;q=0.5',
  'gzip;q=0, *;q=1',
  'identity',
])('leaves transport compression to Next.js for Accept-Encoding %s', async encoding => {
  const page = { photos: [{ id: 'media', title: 'Large payload '.repeat(500) }], hasMore: true };
  jest.mocked(getGridMetadataPageCached).mockResolvedValueOnce(page as Awaited<ReturnType<typeof getGridMetadataPageCached>>);
  const response = await GET(request('grid', 864, encoding));

  expect(response.headers.get('Content-Encoding')).toBeNull();
  expect(response.headers.get('Vary')).toBe('Accept-Encoding');
  expect(await response.json()).toEqual(page);
});

it('uses the saved custom-group scope for subsequent grid pages', async () => {
  jest.mocked(getGroupCatalog).mockResolvedValueOnce({ revision: 1, groups: [{ id: 'custom-project', slug: 'projects',
    label: 'Projects', source: 'custom', scope: 'photo', enabled: true, removed: false }] });
  const req = request('grid', 48);
  const options = JSON.parse(req.nextUrl.searchParams.get('page')!);
  options.group = { id: 'custom-project', value: 'Travel', scope: 'both' };
  req.nextUrl.searchParams.set('page', JSON.stringify(options));
  expect((await GET(req)).status).toBe(200);
  expect(getGridMetadataPageCached).toHaveBeenLastCalledWith(expect.objectContaining({
    group: { id: 'custom-project', value: 'Travel', scope: 'photo' }, hidden: 'exclude',
  }));
});

it('stops loading a group that has been disabled or removed', async () => {
  jest.mocked(getGroupCatalog).mockResolvedValueOnce({ revision: 2, groups: [] });
  const req = request('grid', 48);
  const options = JSON.parse(req.nextUrl.searchParams.get('page')!);
  options.group = { id: 'custom-project', value: 'Travel' };
  req.nextUrl.searchParams.set('page', JSON.stringify(options));
  expect((await GET(req)).status).toBe(404);
});
