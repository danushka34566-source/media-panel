import { notFound } from 'next/navigation';
import { getGroupCatalog } from '@/groups/server';
import { getMediaPageCached, getMediaMetaCached } from '@/media/cache';
import MediaGridContainer from '@/media/MediaGridContainer';
import { INFINITE_SCROLL_GRID_INITIAL } from '@/media';
import { groupPath } from '@/groups';

export default async function GroupPage({ params }: {
  params: Promise<{ group: string, value: string }>
}) {
  const { group: slug, value } = await params;
  const catalog = await getGroupCatalog();
  const definition = catalog.groups.find(group => group.slug === slug &&
    group.source === 'custom' && group.enabled && !group.removed);
  if (!definition || value.length > 100) { notFound(); }
  const group = { id: definition.id, slug: definition.slug, value, scope: definition.scope };
  const options = { group, hidden: 'exclude' as const, sortBy: 'createdAt' as const };
  const [{ photos, hasMore }, { count }] = await Promise.all([
    getMediaPageCached({ ...options, limit: INFINITE_SCROLL_GRID_INITIAL }), getMediaMetaCached(options),
  ]);
  if (!count) { notFound(); }
  return <MediaGridContainer cacheKey={groupPath(definition, value)} photos={photos} count={count}
    initialHasMore={hasMore} group={group} sortBy="createdAt" header={<div className="flex flex-col gap-1">
      <p className="text-sm text-dim">{definition.label}</p>
      <h1 className="text-xl font-medium break-words">{value}</h1>
      <p className="text-sm text-dim">{count} {count === 1 ? 'item' : 'items'}</p>
    </div>} />;
}
