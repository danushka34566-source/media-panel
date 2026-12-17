import 'server-only';
import { cache } from 'react';
import type { MediaQueryOptions } from '@/db';
import { getGroupCatalog } from './server';

const requestCatalog = cache(getGroupCatalog);
const filterGroups = {
  recent: 'recents', year: 'years', camera: 'cameras', lens: 'lenses', album: 'albums',
  tag: 'tags', category: 'categories', studio: 'studios', performer: 'performers',
  contentType: 'content-types', film: 'films', focal: 'focal-lengths',
} as const;

// Resolve scope on the server for every filtered page/count/navigation query.
// Client pagination cannot broaden the configured media availability.
export async function withGroupScopes(options: MediaQueryOptions): Promise<MediaQueryOptions> {
  if (options.hidden === 'include' || options.hidden === 'only') return options;
  const ids = Object.entries(filterGroups).filter(([key]) => Boolean(options[key as keyof typeof filterGroups]))
    .map(([, id]) => id as string);
  if (options.builtinGroup) ids.push(options.builtinGroup);
  if (options.group) ids.push(options.group.id);
  if (!ids.length) return options;
  const catalog = await requestCatalog();
  let types = ['photo', 'video'];
  if (options.mediaScope && options.mediaScope !== 'both') types = types.filter(type => type === options.mediaScope);
  for (const id of ids) {
    const group = catalog.groups.find(group => group.id === id);
    types = types.filter(type => Boolean(group && group.enabled && !group.removed &&
      (group.scope === 'both' || group.scope === type)));
  }
  return { ...options, mediaScope: types.length === 2 ? 'both' : types.length ? types[0] as 'photo' | 'video' : 'none' };
}
