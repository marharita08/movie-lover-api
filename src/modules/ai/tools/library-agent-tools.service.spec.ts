import { MediaType } from 'src/entities';

import { LibraryToolsService } from '../../list/library-tools.service';

import { LibraryAgentToolsService } from './library-agent-tools.service';
import { SeenMediaTracker } from './seen-media-tracker';

describe('LibraryAgentToolsService', () => {
  let libraryToolsService: { checkInLibrary: jest.Mock };
  let tools: ReturnType<LibraryAgentToolsService['createTools']>;

  const invoke = async (name: string, args: Record<string, unknown>) => {
    const target = tools.find((tool) => tool.name === name)! as unknown as {
      invoke: (input: Record<string, unknown>) => Promise<string>;
    };
    return JSON.parse(await target.invoke(args)) as Record<string, unknown>;
  };

  beforeEach(() => {
    libraryToolsService = { checkInLibrary: jest.fn() };
    tools = new LibraryAgentToolsService(
      libraryToolsService as unknown as LibraryToolsService,
    ).createTools('user-1', new SeenMediaTracker());
  });

  it('should split checked ids into found items and ids not in the library', async () => {
    const found = { tmdbId: 459003, type: MediaType.MOVIE, title: 'Mavka' };
    libraryToolsService.checkInLibrary.mockResolvedValue([found]);

    const result = await invoke('check_in_library', {
      tmdbIds: [459003, 913760, 966220],
    });

    expect(result).toEqual({
      inLibrary: [found],
      notInLibrary: [913760, 966220],
    });
  });
});
