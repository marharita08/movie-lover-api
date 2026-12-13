import { MediaType } from 'src/entities';

import { DimensionStat, TasteData } from '../../list/dto';

import { formatTasteDigest } from './taste-digest';

const stat = (
  name: string,
  count: number,
  ratedCount: number,
  averageRating: number | null,
): DimensionStat => ({ name, count, ratedCount, averageRating });

const EMPTY: TasteData = {
  averageRating: null,
  favoriteTitles: [],
  genres: [],
  keywords: [],
  directors: [],
};

describe('formatTasteDigest', () => {
  it('should list favorite titles and liked stats under the user average line', () => {
    const digest = formatTasteDigest({
      ...EMPTY,
      averageRating: 7.84,
      favoriteTitles: [
        {
          tmdbId: 120,
          title: 'The Lord of the Rings',
          type: MediaType.MOVIE,
          year: 2001,
          userRating: 10,
          dateRated: null,
        },
        {
          tmdbId: null,
          title: 'Unknown',
          type: MediaType.TV,
          year: null,
          userRating: 9,
          dateRated: null,
        },
      ],
      directors: [stat('Peter Jackson', 6, 6, 9.5)],
    });

    expect(digest).toBe(
      [
        "User's average rating: 7.84. Liked means rated at or above this average.",
        'Favorite titles: The Lord of the Rings (2001, movie, rated 10, tmdb 120); Unknown (tv, rated 9)',
        'Liked directors (titles, avg user rating): Peter Jackson (6, avg 9.5)',
      ].join('\n'),
    );
  });

  it('should keep genres rated at or above the average with enough ratings, most frequent first', () => {
    const digest = formatTasteDigest({
      ...EMPTY,
      averageRating: 7.84,
      genres: [
        stat('Mystery', 95, 28, 8.64),
        stat('Adventure', 305, 84, 8.12),
        stat('Action', 247, 48, 7.71),
        stat('Musical', 37, 2, 9.5),
        stat('Western', 10, 0, null),
        stat('Fantasy', 258, 76, 8.28),
      ],
    });

    expect(digest).toContain(
      'Liked genres (titles, avg user rating): Adventure (305, avg 8.12); Fantasy (258, avg 8.28); Mystery (95, avg 8.64)',
    );
  });

  it('should cap each section at its limit', () => {
    const genres = Array.from({ length: 10 }, (_, index) =>
      stat(`Genre ${index}`, 100 - index, 10, 9),
    );

    const digest = formatTasteDigest({ ...EMPTY, averageRating: 7, genres });

    expect(digest).toContain('Genre 5 (95, avg 9)');
    expect(digest).not.toContain('Genre 6');
  });

  it('should skip technical keywords', () => {
    const digest = formatTasteDigest({
      ...EMPTY,
      averageRating: 7,
      keywords: [
        stat('aftercreditsstinger', 70, 18, 8.1),
        stat('magic', 62, 23, 8.5),
      ],
    });

    expect(digest).toContain(
      'Liked keywords (titles, avg user rating): magic (62, avg 8.5)',
    );
    expect(digest).not.toContain('aftercreditsstinger');
  });

  it('should return an empty string when there is no data', () => {
    expect(formatTasteDigest(EMPTY)).toBe('');
  });
});
