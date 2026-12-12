import { MediaType } from 'src/entities';

import { formatTasteDigest } from './taste-digest';

describe('formatTasteDigest', () => {
  it('should format favorite titles and stats as labeled lines, skipping empty sections', () => {
    const digest = formatTasteDigest({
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
      genres: [
        { name: 'Fantasy', count: 150, ratedCount: 60, averageRating: 8.2 },
        { name: 'Drama', count: 210, ratedCount: 0, averageRating: null },
      ],
      keywords: [],
      directors: [
        { name: 'Peter Jackson', count: 6, ratedCount: 6, averageRating: 9.5 },
      ],
    });

    expect(digest).toBe(
      [
        'Favorite titles: The Lord of the Rings (2001, movie, rated 10, tmdb 120); Unknown (tv, rated 9)',
        'Top genres (titles, avg user rating): Fantasy (150, avg 8.2); Drama (210)',
        'Top directors (titles, avg user rating): Peter Jackson (6, avg 9.5)',
      ].join('\n'),
    );
  });

  it('should return an empty string when there is no data', () => {
    expect(
      formatTasteDigest({
        favoriteTitles: [],
        genres: [],
        keywords: [],
        directors: [],
      }),
    ).toBe('');
  });
});
