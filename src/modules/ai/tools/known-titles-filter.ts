import { MediaType } from 'src/entities';

import { toMediaKey } from '../utils/media-key';

import type { FindLibraryKeys } from './media-card-collector';

interface TitleRef {
  type: MediaType;
  tmdbId: number;
}

export interface KnownTitlesOptions {
  includeLibraryTitles: boolean;
  previouslyRecommended: ReadonlySet<string>;
}

type MarkedTitle<T> = T & { inLibrary?: true };

/** Marks titles from the user's lists in tool results and hides the ones that cannot be recommended. */
export class KnownTitlesFilter {
  constructor(
    private readonly options: KnownTitlesOptions,
    private readonly findLibraryKeys: FindLibraryKeys,
  ) {}

  /** Adds `inLibrary: true` to titles from the user's lists. */
  async mark<T extends TitleRef>(items: T[]): Promise<MarkedTitle<T>[]> {
    if (items.length === 0) {
      return [];
    }

    const libraryKeys = await this.findLibraryKeys(
      items.map((item) => item.tmdbId),
    );

    return items.map((item) =>
      libraryKeys.has(toMediaKey(item.type, item.tmdbId))
        ? { ...item, inLibrary: true }
        : item,
    );
  }

  /** Drops previously recommended titles and, unless they are allowed, titles from the user's lists. */
  async hide<T extends TitleRef>(items: T[]): Promise<MarkedTitle<T>[]> {
    const { includeLibraryTitles, previouslyRecommended } = this.options;
    const marked = await this.mark(items);

    return marked.filter(
      (item) =>
        !previouslyRecommended.has(toMediaKey(item.type, item.tmdbId)) &&
        (includeLibraryTitles || !item.inLibrary),
    );
  }
}
