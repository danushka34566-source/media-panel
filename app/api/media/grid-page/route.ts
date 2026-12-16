import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGridMetadataPageCached, getMediaPageCached } from '@/media/cache';
import { GRID_METADATA_PAGE_SIZE } from '@/media';
import { isShuffleSeed, SORT_BY_OPTIONS } from '@/media/sort';
import { INFINITE_SCROLL_FULL_MULTIPLE } from '@/media/loading-policy';

const text = z.string().max(1024);
const privateResponse = { 'Cache-Control': 'private, no-store', Vary: 'Accept-Encoding' };
const camera = z.object({ make: text.optional(), model: text.optional() });
const fields = z.object({
  offset: z.number().int().nonnegative().max(2_147_483_647),
  limit: z.number().int().min(1).max(GRID_METADATA_PAGE_SIZE),
  sortBy: z.enum(SORT_BY_OPTIONS.map(({ sortBy }) => sortBy)).optional(),

  shuffleSeed: z.string().refine(isShuffleSeed).optional(),
  shuffleAfterId: z.string().min(1).max(128).optional(),
  excludeFromFeeds: z.boolean().optional(),
  excludeIds: z.array(z.string().max(128)).max(100).optional(),
  query: text.optional(),
  album: z.object({ id: text, slug: text, title: text }).optional(),
  group: z.object({ id: z.string().regex(/^custom-[a-z0-9-]{1,64}$/), value: z.string().min(1).max(100) }).optional(),
  category: text.optional(),
  contentType: text.optional(),
  performer: text.optional(),
  recent: z.boolean().optional(),
  studio: text.optional(),
  year: z.string().regex(/^\d{1,4}$/).optional(),
  camera: camera.optional(),
  lens: camera.optional(),
  tag: text.optional(),

  film: text.optional(),
  focal: z.number().finite().optional(),
}).refine(options => options.sortBy === 'shuffle'
  ? options.shuffleSeed !== undefined
  : options.shuffleSeed === undefined && options.shuffleAfterId === undefined);

export async function GET(request: NextRequest) {
  const parameters = request.nextUrl.searchParams.get('page') ?? '';
  const view = request.nextUrl.searchParams.get('view') ?? 'grid';
  const options = fields.safeParse(parseParameters(parameters));
  if (!options.success || (view !== 'grid' && view !== 'full') ||
      (view === 'full' && options.data.limit > INFINITE_SCROLL_FULL_MULTIPLE)) {
    return NextResponse.json({ error: 'Invalid grid page' }, {
      status: 400,
      headers: privateResponse,
    });
  }

  try {
    if (options.data.group) {
      const { getGroupCatalog } = await import('@/groups/server');
      const requested = options.data.group;
      const catalog = await getGroupCatalog();
      const group = catalog.groups.find(group => group.id === requested.id && group.source === 'custom' && group.enabled && !group.removed);
      if (!group) {
        return NextResponse.json({ error: 'Group not found' }, { status: 404, headers: privateResponse });
      }
      // Scope is authoritative on the server, including subsequent pages.
      Object.assign(options.data.group, { scope: group.scope });
    }
    const page = view === 'full'
      ? await getMediaPageCached({
        offset: options.data.offset,
        limit: options.data.limit,
        sortBy: options.data.sortBy,

        shuffleSeed: options.data.shuffleSeed,
        shuffleAfterId: options.data.shuffleAfterId,
        excludeFromFeeds: true,
        hidden: 'exclude',
      })
      : await getGridMetadataPageCached({ ...options.data, hidden: 'exclude' });
    // Next.js applies transport compression. Pre-compressing this body causes
    // a second gzip layer and leaves compressed bytes after browser decoding.
    return NextResponse.json(page, { headers: privateResponse });
  } catch {
    return NextResponse.json({ error: 'Could not load grid page' }, {
      status: 503,
      headers: privateResponse,
    });
  }
}

function parseParameters(parameters: string): unknown {
  if (parameters.length > 12_000) { return undefined; }
  try { return JSON.parse(parameters); } catch { return undefined; }
}
