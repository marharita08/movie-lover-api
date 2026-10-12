import { MediaType } from 'src/entities';

import { DiscoverSortBy } from '../dto/discover-filters.dto';

export const DISCOVER_CACHE_TTL_MS = 3_600_000;

export const DISCOVER_SORT_FIELDS: Record<
  MediaType,
  Record<DiscoverSortBy, string>
> = {
  [MediaType.MOVIE]: {
    [DiscoverSortBy.POPULARITY]: 'popularity.desc',
    [DiscoverSortBy.RATING]: 'vote_average.desc',
    [DiscoverSortBy.RELEASE_DATE]: 'primary_release_date.desc',
  },
  [MediaType.TV]: {
    [DiscoverSortBy.POPULARITY]: 'popularity.desc',
    [DiscoverSortBy.RATING]: 'vote_average.desc',
    [DiscoverSortBy.RELEASE_DATE]: 'first_air_date.desc',
  },
};
