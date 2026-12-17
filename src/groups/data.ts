import 'server-only';

import { query } from '@/platforms/postgres';
import { safelyQuery } from '@/db/query';
import { getGroupCatalog, getGroupCatalogSafe } from './server';
import { groupPath, visibleGroups, groupMediaScope } from '.';
import { getUniqueCategories, getUniqueStudiosWithMeta, getUniquePerformersWithMeta,
  getUniqueVideoContentTypesWithMeta } from '@/media/query';
import { pathForCategory, pathForStudio, pathForPerformer, pathForContentType } from '@/app/path';

export type GroupValueSet = { id: string, items: { value: string, count: number, path: string }[] };

export async function getCustomGroupValues(includeHidden = false) {
  const catalog = await getGroupCatalog();
  const groups = (includeHidden ? catalog.groups.filter(group => !group.removed) : visibleGroups(catalog))
    .filter(group => group.source === 'custom');
  if (!groups.length) { return [] as GroupValueSet[]; }
  const { rows } = await safelyQuery(() => query<{ id: string, value: string, count: string }>(`
    SELECT definition.id, value, COUNT(DISTINCT media.url)::text AS count
    FROM media
    JOIN jsonb_to_recordset($1::jsonb) AS definition(id text, scope text)
      ON media.custom_groups ? definition.id
      AND ($2::boolean OR definition.scope='both' OR media.media_type=definition.scope)
    CROSS JOIN LATERAL jsonb_array_elements_text(media.custom_groups->definition.id) AS value
    WHERE ($2::boolean OR media.hidden IS NOT TRUE)
    GROUP BY definition.id, value ORDER BY COUNT(DISTINCT media.url) DESC, value ASC
  `, [JSON.stringify(groups.map(({ id, scope }) => ({ id, scope }))), includeHidden]), 'getCustomGroupValues');
  return groups.map(group => ({ id: group.id, items: rows.filter(row => row.id === group.id)
    .map(row => ({ value: row.value, count: Number(row.count), path: groupPath(group, row.value) })) }));
}

export async function getExtraGroupData(): Promise<GroupValueSet[]> {
  const catalog = await getGroupCatalogSafe();
  const load = <T>(id: string, read: (scope?: 'photo' | 'video') => Promise<T[]>): Promise<T[]> => {
    const scope = groupMediaScope(catalog, id);
    return scope === 'none' ? Promise.resolve([]) : read(scope === 'both' ? undefined : scope);
  };
  const [custom, categories, studios, performers, contentTypes] = await Promise.all([
    getCustomGroupValues(), load('categories', getUniqueCategories),
    load('studios', getUniqueStudiosWithMeta), load('performers', getUniquePerformersWithMeta),
    load('content-types', getUniqueVideoContentTypesWithMeta),
  ]);
  return [
    ...custom,
    { id: 'categories', items: categories.map(row => ({ value: row.category, count: row.count, path: pathForCategory(row.category) })) },
    { id: 'studios', items: studios.map(row => ({ value: row.studio, count: row.count, path: pathForStudio(row.studio) })) },
    { id: 'performers', items: performers.map(row => ({ value: row.performer, count: row.count, path: pathForPerformer(row.performer) })) },
    { id: 'content-types', items: contentTypes.map(row => ({ value: row.contentType, count: row.count, path: pathForContentType(row.contentType) })) },
  ].filter(set => visibleGroups(catalog).some(group => group.id === set.id));
}
