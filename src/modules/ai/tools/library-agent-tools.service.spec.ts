import { MediaType } from 'src/entities';

import { LibraryToolsService } from '../../list/library-tools.service';

import { LibraryAgentToolsService } from './library-agent-tools.service';
import { SeenMediaTracker } from './seen-media-tracker';

describe('LibraryAgentToolsService', () => {
  let libraryToolsService: jest.Mocked<
    Pick<
      LibraryToolsService,
      'getLibraryProfile' | 'queryLibrary' | 'checkInLibrary'
    >
  >;
  let tracker: SeenMediaTracker;
  let tools: ReturnType<LibraryAgentToolsService['createTools']>;

  const getTool = (name: string) => tools.find((t) => t.name === name)!;
  const run = async (name: string, input: object): Promise<any> =>
    JSON.parse((await getTool(name).invoke(input as never)) as string);

  beforeEach(() => {
    libraryToolsService = {
      getLibraryProfile: jest.fn(),
      queryLibrary: jest.fn(),
      checkInLibrary: jest.fn(),
    };
    tracker = new SeenMediaTracker();
    tools = new LibraryAgentToolsService(
      libraryToolsService as unknown as LibraryToolsService,
    ).createTools('user-1', tracker);
  });

  it('should expose the three library tools', () => {
    expect(tools.map((t) => t.name)).toEqual([
      'get_library_profile',
      'query_library',
      'check_in_library',
    ]);
  });

  it('should query the library for the bound user and track returned ids', async () => {
    libraryToolsService.queryLibrary.mockResolvedValue({
      results: [{ tmdbId: 7, type: MediaType.MOVIE, lists: ['Watched'] }],
      totalResults: 1,
    } as never);

    const result = await run('query_library', { genre: 'Drama', limit: 5 });

    expect(libraryToolsService.queryLibrary).toHaveBeenCalledWith('user-1', {
      genre: 'Drama',
      limit: 5,
    });
    expect(result.totalResults).toBe(1);
    expect(tracker.has(MediaType.MOVIE, 7)).toBe(true);
  });

  it('should not accept a userId parameter from the model', () => {
    const schema = getTool('query_library').schema as {
      shape: Record<string, unknown>;
    };

    expect(schema.shape).not.toHaveProperty('userId');
  });

  it('should check ids in the library for the bound user', async () => {
    libraryToolsService.checkInLibrary.mockResolvedValue([
      { tmdbId: 9, type: MediaType.TV },
    ] as never);

    await run('check_in_library', { tmdbIds: [9, 10] });

    expect(libraryToolsService.checkInLibrary).toHaveBeenCalledWith('user-1', {
      tmdbIds: [9, 10],
    });
    expect(tracker.has(MediaType.TV, 9)).toBe(true);
  });

  it('should return the library profile and track rated titles', async () => {
    libraryToolsService.getLibraryProfile.mockResolvedValue({
      topRated: [{ tmdbId: 1, type: MediaType.MOVIE }],
      lowestRated: [{ tmdbId: null, type: MediaType.MOVIE }],
      recentlyRated: [{ tmdbId: 2, type: MediaType.TV }],
    } as never);

    await run('get_library_profile', {});

    expect(libraryToolsService.getLibraryProfile).toHaveBeenCalledWith(
      'user-1',
    );
    expect(tracker.has(MediaType.MOVIE, 1)).toBe(true);
    expect(tracker.has(MediaType.TV, 2)).toBe(true);
  });

  it('should return an error object when the library query fails', async () => {
    libraryToolsService.queryLibrary.mockRejectedValue(new Error('db down'));

    const result = await run('query_library', {});

    expect(result).toEqual({ error: 'Request failed' });
  });
});
