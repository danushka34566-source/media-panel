import { getExtraGroupData } from '@/groups/data';
import { getGroupCatalogSafe } from '@/groups/server';
import { groupMediaScope } from '@/groups';
import {
  getMediaMeta,
  getUniqueCameras,
  getUniqueFilms,
  getUniqueFocalLengths,
  getUniqueLenses,

  getUniqueTags,
  getUniqueYears,
} from '@/media/query';

import { createLensKey } from '@/lens';
import { sortTagsByCount } from '@/tag';
import { sortCategoriesByCount } from '@/category';
import { sortFocalLengths } from '@/focal';
import { getAlbumsWithMeta } from '@/album/query';

type CategoryData = Awaited<ReturnType<typeof getDataForCategories>>;

export const NULL_CATEGORY_DATA: CategoryData = {
  recents: [],
  years: [],
  cameras: [],
  lenses: [],
  tags: [],

  films: [],
  focalLengths: [],
  albums: [],
  extraGroups: [],
};

export const getDataForCategories = async () => {
  const catalog = await getGroupCatalogSafe();
  const load = <T>(id: string, read: (scope?: 'photo' | 'video') => Promise<T[]>): Promise<T[]> => {
    const scope = groupMediaScope(catalog, id);
    return scope === 'none' ? Promise.resolve([]) : read(scope === 'both' ? undefined : scope);
  };
  return Promise.all([
  Promise.resolve(catalog),
  getExtraGroupData().catch(() => []),
  load('recents', scope => getMediaMeta({ recent: true, mediaScope: scope })
    .then(({ count, dateRange }) => count && dateRange
      ? [{
        count,
        lastModified: new Date(dateRange?.end ?? ''),
      }] : []))
    .catch(() => []),
  load('years', getUniqueYears)
    .catch(() => []),
  load('cameras', getUniqueCameras)
    .then(sortCategoriesByCount)
    .catch(() => []),
  load('lenses', getUniqueLenses)
    .then(sortCategoriesByCount)
    .catch(() => []),
  load('tags', getUniqueTags)
    .then(sortTagsByCount)
    .catch(() => []),
  load('films', getUniqueFilms)
    .then(sortCategoriesByCount)
    .catch(() => []),
  load('focal-lengths', getUniqueFocalLengths)
    .then(sortFocalLengths)
    .catch(() => []),
  load('albums', getAlbumsWithMeta)
    .catch(() => []),
]).then(([
  catalog,
  extraGroups,
  recents = [],
  years = [],
  cameras = [],
  lenses = [],
  tags = [],

  films = [],
  focalLengths = [],
  albums = [],
]) => {
  const enabled = (id: string) => catalog.groups.some(group => group.id === id && group.enabled && !group.removed);
  return ({
    recents: enabled('recents') ? recents : [],
    years: enabled('years') ? years : [],
    cameras: enabled('cameras') ? cameras : [],
    lenses: enabled('lenses') ? lenses : [],
    tags: enabled('tags') ? tags : [],

    films: enabled('films') ? films : [],
    focalLengths: enabled('focal-lengths') ? focalLengths : [],
    albums: enabled('albums') ? albums : [],
    extraGroups,
  }); });
};

export const getCountsForCategories = (data: CategoryData) => {
  const {
    recents,
    years,
    cameras,
    lenses,
    albums,
    tags,

    films,
    focalLengths,
  } = data;

  return {
    recents: recents[0]?.count
      ? { count: recents[0].count }
      : {} as Record<string, number>,
    years: years.reduce((acc, year) => {
      acc[year.year] = year.count;
      return acc;
    }, {} as Record<string, number>),
    albums: albums.reduce((acc, { album, count }) => {
      acc[album.slug] = count;
      return acc;
    }, {} as Record<string, number>),
    cameras: cameras.reduce((acc, camera) => {
      acc[camera.cameraKey] = camera.count;
      return acc;
    }, {} as Record<string, number>),
    lenses: lenses.reduce((acc, lens) => {
      acc[createLensKey(lens.lens)] = lens.count;
      return acc;
    }, {} as Record<string, number>),
    tags: tags.reduce((acc, tag) => {
      acc[tag.tag] = tag.count;
      return acc;
    }, {} as Record<string, number>),

    films: films.reduce((acc, film) => {
      acc[film.film] = film.count;
      return acc;
    }, {} as Record<string, number>),
    focalLengths: focalLengths.reduce((acc, focalLength) => {
      acc[focalLength.focal] = focalLength.count;
      return acc;
    }, {} as Record<string, number>),
  };
};
