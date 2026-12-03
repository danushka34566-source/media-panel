import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGridMetadataPageCached } from '@/media/cache';
import { INFINITE_SCROLL_GRID_MULTIPLE } from '@/media';
import { SORT_BY_OPTIONS } from '@/media/sort';

const text = z.string().max(1024);
const privateResponse = { 'Cache-Control': 'private, no-store' };
const camera = z.object({ make: text.optional(), model: text.optional() });
const fields = z.object({
  offset: z.number().int().nonnegative().max(2_147_483_647),
  limit: z.number().int().min(1).max(INFINITE_SCROLL_GRID_MULTIPLE),
  sortBy: z.enum(SORT_BY_OPTIONS.map(({ sortBy }) => sortBy)).optional(),
  sortWithPriority: z.boolean().optional(),
  excludeFromFeeds: z.boolean().optional(),
  excludeIds: z.array(z.string().max(128)).max(100).optional(),
  query: text.optional(),
  album: z.object({ id: text, slug: text, title: text }).optional(),
  category: text.optional(),
  contentType: text.optional(),
  performer: text.optional(),
  recent: z.boolean().optional(),
  studio: text.optional(),
  year: z.string().regex(/^\d{1,4}$/).optional(),
  camera: camera.optional(),
  lens: camera.optional(),
  tag: text.optional(),
  recipe: text.optional(),
  film: text.optional(),
  focal: z.number().finite().optional(),
});

export async function GET(request: NextRequest) {
  const parameters = request.nextUrl.searchParams.get('page') ?? '';
  const options = fields.safeParse(parseParameters(parameters));
  if (!options.success) {
    return NextResponse.json({ error: 'Invalid grid page' }, {
      status: 400,
      headers: privateResponse,
    });
  }

  try {
    const page = await getGridMetadataPageCached({ ...options.data, hidden: 'exclude' });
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
