import { MediaType } from 'src/entities';

import {
  MovieDto,
  MultiSearchMediaType,
  PersonResponseDto,
  TmdbAggregateCreditsResponseDto,
  TmdbCreditsResponseDto,
  TmdbMovieDetailsResponseDto,
  TMDBMoviesResponseDto,
  TmdbPersonResponseDto,
  TmdbTvShowDetailsResponseDto,
  TvShowResponseDto,
} from './dto';
import { TmdbResponseMapperService } from './tmdb-response-mapper.service';

describe('TmdbResponseMapperService', () => {
  let service: TmdbResponseMapperService;

  beforeEach(() => {
    service = new TmdbResponseMapperService();
  });

  describe('mapMovieDetails', () => {
    it('should map snake_case fields to camelCase', () => {
      const input = {
        id: 1,
        backdrop_path: '/backdrop.jpg',
        poster_path: '/poster.jpg',
        imdb_id: 'tt1234567',
        original_language: 'en',
        original_title: 'Original Title',
        release_date: '2024-01-01',
        vote_average: 8.5,
        vote_count: 1000,
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
        belongs_to_collection: null,
      } as unknown as TmdbMovieDetailsResponseDto;

      const result = service.mapMovieDetails(input);

      expect(result.backdropPath).toBe('/backdrop.jpg');
      expect(result.posterPath).toBe('/poster.jpg');
      expect(result.imdbId).toBe('tt1234567');
      expect(result.originalLanguage).toBe('en');
      expect(result.originalTitle).toBe('Original Title');
      expect(result.releaseDate).toBe('2024-01-01');
      expect(result.voteAverage).toBe(8.5);
      expect(result.voteCount).toBe(1000);
    });

    it('should map belongs_to_collection if present', () => {
      const input = {
        belongs_to_collection: {
          id: 10,
          name: 'Collection',
          poster_path: '/poster.jpg',
          backdrop_path: '/backdrop.jpg',
        },
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
      } as unknown as TmdbMovieDetailsResponseDto;

      const result = service.mapMovieDetails(input);

      expect(result.belongsToCollection).toEqual({
        id: 10,
        name: 'Collection',
        posterPath: '/poster.jpg',
        backdropPath: '/backdrop.jpg',
      });
    });

    it('should return null for belongs_to_collection if not present', () => {
      const input = {
        belongs_to_collection: null,
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
      } as unknown as TmdbMovieDetailsResponseDto;

      const result = service.mapMovieDetails(input);

      expect(result.belongsToCollection).toBeNull();
    });

    it('should handle missing production arrays gracefully', () => {
      const input = {
        belongs_to_collection: null,
      } as unknown as TmdbMovieDetailsResponseDto;

      const result = service.mapMovieDetails(input);

      expect(result.productionCompanies).toEqual([]);
      expect(result.productionCountries).toEqual([]);
      expect(result.spokenLanguages).toEqual([]);
      expect(result.keywords).toEqual([]);
    });

    it('should map appended keywords', () => {
      const input = {
        belongs_to_collection: null,
        keywords: { keywords: [{ id: 1, name: 'desert' }] },
      } as unknown as TmdbMovieDetailsResponseDto;

      const result = service.mapMovieDetails(input);

      expect(result.keywords).toEqual([{ id: 1, name: 'desert' }]);
    });
  });

  describe('mapMoviesResponse', () => {
    it('should map page, totalPages, totalResults and results', () => {
      const input = {
        page: 1,
        total_pages: 10,
        total_results: 200,
        results: [
          {
            id: 1,
            backdrop_path: '/backdrop.jpg',
            genre_ids: [1, 2],
            original_language: 'en',
            original_title: 'Original',
            poster_path: '/poster.jpg',
            release_date: '2024-01-01',
            vote_average: 7.5,
            vote_count: 500,
          },
        ],
      } as unknown as TMDBMoviesResponseDto;

      const result = service.mapMoviesResponse(input);

      expect(result.page).toBe(1);
      expect(result.totalPages).toBe(10);
      expect(result.totalResults).toBe(200);
      expect(result.results[0].backdropPath).toBe('/backdrop.jpg');
      expect(result.results[0].genreIds).toEqual([1, 2]);
      expect(result.results[0].originalLanguage).toBe('en');
    });
  });

  describe('mapCredits', () => {
    it('should map character from "character" field for regular credits', () => {
      const input = {
        id: 1,
        cast: [
          {
            id: 1,
            name: 'Actor',
            character: 'Hero',
            profile_path: '/profile.jpg',
            order: 0,
          },
        ],
        crew: [],
      } as unknown as TmdbCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.cast[0].character).toBe('Hero');
    });

    it('should map character from roles[0] for aggregate credits', () => {
      const input = {
        id: 1,
        cast: [
          {
            id: 1,
            name: 'Actor',
            roles: [{ character: 'Hero' }, { character: 'Villain' }],
            profile_path: '/profile.jpg',
            order: 0,
          },
        ],
        crew: [],
      } as unknown as TmdbAggregateCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.cast[0].character).toBe('Hero');
    });

    it('should return empty character if cast member has no character or roles', () => {
      const input = {
        id: 1,
        cast: [{ id: 1, name: 'Actor', profile_path: null, order: 0 }],
        crew: [],
      } as unknown as TmdbCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.cast[0].character).toBe('');
    });

    it('should map job from "job" field for regular credits', () => {
      const input = {
        id: 1,
        cast: [],
        crew: [
          {
            id: 2,
            name: 'Director',
            job: 'Director',
            department: 'Directing',
            profile_path: null,
          },
        ],
      } as unknown as TmdbCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.crew[0].job).toBe('Director');
    });

    it('should map job from jobs[0] for aggregate credits', () => {
      const input = {
        id: 1,
        cast: [],
        crew: [
          {
            id: 2,
            name: 'Director',
            jobs: [{ job: 'Director' }, { job: 'Producer' }],
            department: 'Directing',
            profile_path: null,
          },
        ],
      } as unknown as TmdbAggregateCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.crew[0].job).toBe('Director');
    });

    it('should handle missing cast and crew gracefully', () => {
      const input = { id: 1 } as unknown as TmdbCreditsResponseDto;

      const result = service.mapCredits(input);

      expect(result.cast).toEqual([]);
      expect(result.crew).toEqual([]);
    });
  });

  describe('mapPerson', () => {
    it('should map all snake_case fields to camelCase', () => {
      const input = {
        id: 1,
        also_known_as: ['Name 1'],
        known_for_department: 'Acting',
        place_of_birth: 'New York',
        profile_path: '/profile.jpg',
        imdb_id: 'nm1234567',
      } as unknown as TmdbPersonResponseDto;

      const result = service.mapPerson(input);

      expect(result.alsoKnownAs).toEqual(['Name 1']);
      expect(result.knownForDepartment).toBe('Acting');
      expect(result.placeOfBirth).toBe('New York');
      expect(result.profilePath).toBe('/profile.jpg');
      expect(result.imdbId).toBe('nm1234567');
    });
  });

  describe('mapTvShowDetails', () => {
    it('should map snake_case fields to camelCase', () => {
      const input = {
        id: 1,
        backdrop_path: '/backdrop.jpg',
        first_air_date: '2024-01-01',
        last_air_date: '2024-12-01',
        in_production: true,
        number_of_episodes: 10,
        number_of_seasons: 2,
        origin_country: ['US'],
        original_language: 'en',
        original_name: 'Original Name',
        poster_path: '/poster.jpg',
        vote_average: 8.0,
        vote_count: 500,
        episode_run_time: [45],
        created_by: [],
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
        seasons: [],
        external_ids: { imdb_id: 'tt7654321' },
        next_episode_to_air: null,
      } as unknown as TmdbTvShowDetailsResponseDto;

      const result = service.mapTvShowDetails(input);

      expect(result.backdropPath).toBe('/backdrop.jpg');
      expect(result.firstAirDate).toBe('2024-01-01');
      expect(result.inProduction).toBe(true);
      expect(result.numberOfEpisodes).toBe(10);
      expect(result.numberOfSeasons).toBe(2);
      expect(result.originalName).toBe('Original Name');
      expect(result.imdbId).toBe('tt7654321');
      expect(result.nextEpisodeToAir).toBeNull();
    });

    it('should map nextEpisodeToAir when present', () => {
      const input = {
        id: 1,
        created_by: [],
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
        seasons: [],
        external_ids: {},
        next_episode_to_air: {
          air_date: '2024-12-25',
        },
      } as unknown as TmdbTvShowDetailsResponseDto;

      const result = service.mapTvShowDetails(input);

      expect(result.nextEpisodeToAir).toEqual({
        airDate: '2024-12-25',
      });
    });

    it('should return null for nextEpisodeToAir when not present', () => {
      const input = {
        id: 1,
        created_by: [],
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
        seasons: [],
        external_ids: {},
        next_episode_to_air: null,
      } as unknown as TmdbTvShowDetailsResponseDto;

      const result = service.mapTvShowDetails(input);

      expect(result.nextEpisodeToAir).toBeNull();
    });

    it('should handle missing arrays gracefully', () => {
      const input = {
        external_ids: {},
        next_episode_to_air: null,
      } as unknown as TmdbTvShowDetailsResponseDto;

      const result = service.mapTvShowDetails(input);

      expect(result.createdBy).toEqual([]);
      expect(result.productionCompanies).toEqual([]);
      expect(result.seasons).toEqual([]);
      expect(result.keywords).toEqual([]);
    });

    it('should map appended keywords from results', () => {
      const input = {
        external_ids: {},
        next_episode_to_air: null,
        keywords: { results: [{ id: 9714, name: 'detective' }] },
      } as unknown as TmdbTvShowDetailsResponseDto;

      const result = service.mapTvShowDetails(input);

      expect(result.keywords).toEqual([{ id: 9714, name: 'detective' }]);
    });
  });

  describe('mapMultiSearch', () => {
    it('should map multi-search response with movie results', () => {
      const mockMovieData = {
        id: 1,
        backdrop_path: '/backdrop.jpg',
        poster_path: '/poster.jpg',
        original_language: 'en',
        original_title: 'Original Title',
        release_date: '2024-01-01',
        vote_average: 8.5,
        vote_count: 1000,
        genre_ids: [28, 12],
        title: 'Test Movie',
        adult: false,
        overview: 'Test Overview',
        popularity: 10.5,
        video: false,
      };

      const mockInput = {
        page: 1,
        results: [
          {
            ...mockMovieData,
            media_type: MultiSearchMediaType.MOVIE,
          },
        ],
        total_pages: 10,
        total_results: 100,
      };

      const result = service.mapMultiSearch(mockInput);
      const firstResult = result.results[0] as MovieDto & {
        mediaType: MultiSearchMediaType;
      };

      expect(result.page).toBe(1);
      expect(result.totalPages).toBe(10);
      expect(result.totalResults).toBe(100);
      expect(result.results).toHaveLength(1);
      expect(firstResult.mediaType).toBe(MultiSearchMediaType.MOVIE);
      expect(firstResult.id).toBe(1);
      expect(firstResult.posterPath).toBe('/poster.jpg');
      expect(firstResult.title).toBe('Test Movie');
    });

    it('should map multi-search response with TV show results', () => {
      const mockTvShowData = {
        id: 2,
        name: 'Test TV Show',
        backdrop_path: '/tv-backdrop.jpg',
        poster_path: '/tv-poster.jpg',
        original_language: 'en',
        original_name: 'Original TV Show',
        first_air_date: '2024-01-01',
        vote_average: 7.5,
        vote_count: 500,
        genre_ids: [18, 10765],
        origin_country: ['US'],
        overview: 'Test Overview',
        popularity: 5.5,
      };

      const mockInput = {
        page: 1,
        results: [
          {
            ...mockTvShowData,
            media_type: MultiSearchMediaType.TV,
          },
        ],
        total_pages: 5,
        total_results: 50,
      };

      const result = service.mapMultiSearch(mockInput);
      const firstResult = result.results[0] as TvShowResponseDto & {
        mediaType: MultiSearchMediaType;
      };

      expect(firstResult.mediaType).toBe(MultiSearchMediaType.TV);
      expect(firstResult.name).toBe('Test TV Show');
      expect(firstResult.id).toBe(2);
      expect(firstResult.posterPath).toBe('/tv-poster.jpg');
    });

    it('should map multi-search response with person results', () => {
      const mockPersonData = {
        id: 3,
        name: 'Test Person',
        profile_path: '/person-profile.jpg',
        known_for_department: 'Acting',
        also_known_as: ['Person Alias'],
        gender: 2,
        popularity: 10.5,
        adult: false,
        birthday: '1990-01-01',
        deathday: null,
        placeOfBirth: 'Test Place',
        biography: 'Test Biography',
        homepage: 'https://test.com',
        imdb_id: 'tt1234567',
        place_of_birth: 'Test Place',
      };

      const mockInput = {
        page: 1,
        results: [
          {
            ...mockPersonData,
            media_type: MultiSearchMediaType.PERSON,
          },
        ],
        total_pages: 3,
        total_results: 30,
      };

      const result = service.mapMultiSearch(mockInput);
      const firstResult = result.results[0] as PersonResponseDto & {
        mediaType: MultiSearchMediaType;
      };

      expect(firstResult.mediaType).toBe(MultiSearchMediaType.PERSON);
      expect(firstResult.name).toBe('Test Person');
      expect(firstResult.profilePath).toBe('/person-profile.jpg');
      expect(firstResult.id).toBe(3);
    });

    it('should map multi-search response with mixed media types', () => {
      const mockInput = {
        page: 2,
        results: [
          {
            id: 1,
            backdrop_path: '/backdrop.jpg',
            poster_path: '/poster.jpg',
            original_language: 'en',
            original_title: 'Original Title',
            release_date: '2024-01-01',
            vote_average: 8.5,
            vote_count: 1000,
            genre_ids: [28, 12],
            title: 'Test Movie',
            adult: false,
            overview: 'Test Overview',
            popularity: 10.5,
            video: false,
            media_type: MultiSearchMediaType.MOVIE,
          },
          {
            id: 2,
            name: 'Test TV Show',
            backdrop_path: '/tv-backdrop.jpg',
            poster_path: '/tv-poster.jpg',
            original_language: 'en',
            original_name: 'Original TV Show',
            first_air_date: '2024-01-01',
            vote_average: 7.5,
            vote_count: 500,
            genre_ids: [18, 10765],
            origin_country: ['US'],
            overview: 'Test Overview',
            popularity: 5.5,
            media_type: MultiSearchMediaType.TV,
          },
          {
            id: 3,
            name: 'Test Person',
            profile_path: '/person-profile.jpg',
            known_for_department: 'Acting',
            also_known_as: ['Person Alias'],
            gender: 2,
            popularity: 10.5,
            adult: false,
            birthday: '1990-01-01',
            deathday: null,
            placeOfBirth: 'Test Place',
            biography: 'Test Biography',
            homepage: 'https://test.com',
            imdb_id: 'tt1234567',
            place_of_birth: 'Test Place',
            media_type: MultiSearchMediaType.PERSON,
          },
        ],
        total_pages: 15,
        total_results: 150,
      };

      const result = service.mapMultiSearch(mockInput);

      expect(result.results).toHaveLength(3);
      expect(result.results[0].mediaType).toBe(MultiSearchMediaType.MOVIE);
      expect(result.results[1].mediaType).toBe(MultiSearchMediaType.TV);
      expect(result.results[2].mediaType).toBe(MultiSearchMediaType.PERSON);
    });

    it('should handle empty results array', () => {
      const mockInput = {
        page: 1,
        results: [],
        total_pages: 0,
        total_results: 0,
      };

      const result = service.mapMultiSearch(mockInput);

      expect(result.results).toEqual([]);
      expect(result.page).toBe(1);
      expect(result.totalPages).toBe(0);
      expect(result.totalResults).toBe(0);
    });
  });

  describe('mapPersonSearch', () => {
    it('should map people with their department', () => {
      const result = service.mapPersonSearch({
        page: 1,
        results: [
          { id: 510, name: 'Tim Burton', known_for_department: 'Directing' },
        ],
        total_pages: 1,
        total_results: 1,
      });

      expect(result.results).toEqual([
        { id: 510, name: 'Tim Burton', knownForDepartment: 'Directing' },
      ]);
    });
  });

  describe('mapCompanySearch', () => {
    it('should map companies and normalize empty countries to null', () => {
      const result = service.mapCompanySearch({
        page: 1,
        results: [
          { id: 41077, name: 'A24', origin_country: 'US' },
          { id: 1, name: 'A25', origin_country: '' },
        ],
        total_pages: 1,
        total_results: 2,
      });

      expect(result.results).toEqual([
        { id: 41077, name: 'A24', originCountry: 'US' },
        { id: 1, name: 'A25', originCountry: null },
      ]);
    });
  });

  describe('mapCombinedCredits', () => {
    it('should map cast and crew, keeping only movie and TV credits', () => {
      const result = service.mapCombinedCredits({
        cast: [
          {
            id: 1,
            media_type: 'tv',
            name: 'Show',
            first_air_date: '2020-01-01',
            character: 'Host',
            vote_average: 7,
            vote_count: 10,
          },
          {
            id: 2,
            media_type: 'person',
            vote_average: 0,
            vote_count: 0,
          },
        ],
        crew: [
          {
            id: 3,
            media_type: 'movie',
            title: 'Big Fish',
            release_date: '',
            job: 'Director',
            vote_average: 7.7,
            vote_count: 5000,
          },
        ],
      });

      expect(result).toEqual({
        cast: [
          {
            id: 1,
            type: MediaType.TV,
            title: 'Show',
            releaseDate: '2020-01-01',
            role: 'Host',
            voteAverage: 7,
            voteCount: 10,
          },
        ],
        crew: [
          {
            id: 3,
            type: MediaType.MOVIE,
            title: 'Big Fish',
            releaseDate: null,
            role: 'Director',
            voteAverage: 7.7,
            voteCount: 5000,
          },
        ],
      });
    });
  });

  describe('mapCollectionDetails', () => {
    it('should map the collection and its parts as movies', () => {
      const result = service.mapCollectionDetails({
        id: 86311,
        name: 'The Avengers Collection',
        overview: 'MCU',
        parts: [
          {
            adult: false,
            backdrop_path: null,
            genre_ids: [28],
            id: 24428,
            original_language: 'en',
            original_title: 'The Avengers',
            overview: 'Overview',
            popularity: 50,
            poster_path: '/p.jpg',
            release_date: '2012-04-25',
            title: 'The Avengers',
            video: false,
            vote_average: 7.7,
            vote_count: 30000,
          },
        ],
      });

      expect(result.id).toBe(86311);
      expect(result.parts[0]).toMatchObject({
        id: 24428,
        title: 'The Avengers',
        releaseDate: '2012-04-25',
      });
    });
  });
});
