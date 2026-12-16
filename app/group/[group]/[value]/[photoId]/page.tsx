import { notFound } from 'next/navigation';
import { getGroupCatalog } from '@/groups/server';
import { getMediaCached } from '@/media/cache';
import MediaDetailPage from '@/media/MediaDetailPage';
import { getCollectionDetailNavigation } from '@/media/collection-media-detail';
import { getMediaMetaCached } from '@/media/cache';
import Link from 'next/link';
import { groupPath } from '@/groups';

export default async function GroupMediaPage({ params }: {
  params: Promise<{ group: string, value: string, photoId: string }>
}) {
  const { group: slug, value, photoId } = await params;
  const catalog = await getGroupCatalog();
  const definition = catalog.groups.find(group => group.slug === slug &&
    group.source === 'custom' && group.enabled && !group.removed);
  if (!definition) { notFound(); }
  const group = { id: definition.id, slug: definition.slug, value, scope: definition.scope };
  const photos = await getMediaCached({ group, ids: [photoId], limit: 1, hidden: 'exclude' });
  if (!photos.length) { notFound(); }
  return <MediaDetailPage photo={photos[0]} photos={photos} group={group}
    sortBy="createdAt"
    detailNavigation={getCollectionDetailNavigation(photoId, { group, sortBy: 'createdAt' })}
    collectionMetadata={getMediaMetaCached({ group })}
    headerOverride={({ count }) => <div className="flex flex-col gap-1">
      <Link href={groupPath(definition, value)} className="text-sm text-dim">{definition.label}</Link>
      <h1 className="text-xl font-medium">{value}</h1>
      <p className="text-sm text-dim">{count} items</p>
    </div>} />;
}
