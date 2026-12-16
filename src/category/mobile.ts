import { getTopNonFavTags, tagsHaveFavs } from '@/tag';
import { MediaSetCategories } from '@/category';


const MAX_ALBUM_TAG_COUNT = 3;
const MINIMUM_TOP_ENTITIES = 3;

export const getTopEntities = ({
  tags,
  recents,
  albums,

  films,
  focalLengths,
  cameras,
  lenses,
}: MediaSetCategories) => ({
  hasFavs: tagsHaveFavs(tags),
  hasRecents: recents.length > 0,
  albums: albums.slice(0, MAX_ALBUM_TAG_COUNT),
  tags: getTopNonFavTags(tags).slice(0, MAX_ALBUM_TAG_COUNT),

  film: films[0]?.film,
  focal: focalLengths[0]?.focal,
  camera: cameras[0]?.camera,
  lens: lenses[0]?.lens,
});

export const hasEnoughTopEntities = (categories: MediaSetCategories) => {
  const entityCount = Object.values(getTopEntities(categories))
    .reduce<number>((acc, entity) => {
      if (Array.isArray(entity)) {
        return acc + entity.length;
      } else {
        return Boolean(entity) ? acc + 1 : acc;
      }
    }, 0);

  return entityCount > MINIMUM_TOP_ENTITIES;
};
