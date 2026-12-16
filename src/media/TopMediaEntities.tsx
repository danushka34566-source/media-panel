import { useGroups } from '@/groups/GroupProvider';
import MediaCamera from '@/camera/MediaCamera';
import { MediaSetCategories } from '@/category';
import MaskedScroll from '@/components/MaskedScroll';
import MediaAlbum from '@/album/MediaAlbum';
import MediaTag from '@/tag/MediaTag';
import PersonalFavoritesLink from './PersonalFavoritesLink';
import clsx from 'clsx/lite';

import MediaRecents from '@/recents/MediaRecents';
import MediaYear from '@/year/MediaYear';
import { Folder } from 'lucide-react';
import MediaFilm from '@/film/MediaFilm';
import MediaFocalLength from '@/focal/MediaFocalLength';
import MediaLens from '@/lens/MediaLens';

import LoaderButton from '@/components/primitives/LoaderButton';
import { useAppState } from '@/app/AppState';
import { ComponentProps, useMemo } from 'react';
import EntityLink from '@/components/entity/EntityLink';
import { useAppText } from '@/i18n/state/client';
import { getTopEntities } from '@/category/mobile';
import { BiExpandVertical } from 'react-icons/bi';

const ENTITY_LINK_PROPS: Partial<ComponentProps<typeof EntityLink>> = {
  badged: true,
  badgeType: 'medium',
  truncate: false,
};

export default function TopMediaEntities({
  className,
  ...categories
}: MediaSetCategories & {
  className?: string
}) {
  const { setIsCommandKOpen } = useAppState();
  const { groups } = useGroups();

  const { utility } = useAppText();

  const {
    hasRecents,
    albums,
    tags,
    camera,
    lens,

    film,
    focal,
  } = useMemo(() => getTopEntities(categories), [categories]);

  return (
    <MaskedScroll
      direction="horizontal"
      className={clsx(
        'flex whitespace-nowrap gap-x-3',
        // Prevent shadow clipping
        'py-1',
        className,
      )}
      fadeSize={50}
    >
      {groups.map(group => {
        switch (group.id) {
          case 'favourites': return <PersonalFavoritesLink key={group.id} {...ENTITY_LINK_PROPS} />;
          case 'recents': return hasRecents && <MediaRecents key={group.id} {...ENTITY_LINK_PROPS} />;
          case 'years': return categories.years.slice(0, 3).map(({ year }) =>
            <MediaYear key={year} year={year} {...ENTITY_LINK_PROPS} />);
          case 'albums': return albums.map(({ album }) => <MediaAlbum key={album.id} album={album} {...ENTITY_LINK_PROPS} />);
          case 'tags': return tags.map(({ tag }) => <MediaTag key={tag} tag={tag} {...ENTITY_LINK_PROPS} />);
          case 'cameras': return camera && <MediaCamera key={group.id} camera={camera} {...ENTITY_LINK_PROPS} />;
          case 'lenses': return lens && <MediaLens key={group.id} lens={lens} {...ENTITY_LINK_PROPS} />;
          case 'films': return film && <MediaFilm key={group.id} film={film} {...ENTITY_LINK_PROPS} />;
          case 'focal-lengths': return focal && <MediaFocalLength key={group.id} focal={focal} {...ENTITY_LINK_PROPS} />;
          default: return categories.extraGroups?.find(set => set.id === group.id)?.items.slice(0, 3)
            .map(item => <EntityLink key={item.value} {...ENTITY_LINK_PROPS} icon={<Folder size={14} />}
              label={item.value} path={item.path} hoverType="none" hoverCount={item.count}
              title={group.label + ': ' + item.value} />);
        }
      })}
      <LoaderButton
        icon={<BiExpandVertical
          className="text-medium translate-y-[0.75px] text-[0.9rem]"
        />}
        onClick={() => setIsCommandKOpen?.(true)}
        hideText="never"
        className={clsx(
          'h-auto pt-[5px] pb-1.5 pl-1 pr-2.5',
          'gap-x-[3px] uppercase tracking-wide',
        )}
      >
        {utility.more}
      </LoaderButton>
    </MaskedScroll>
  );
}
