import { MediaType } from 'src/entities';

import { DEFAULT_CARD_LIMIT, MAX_CARD_SUBMISSIONS } from '../const/const';

import {
  CardCollectorOptions,
  CardSource,
  MediaCardCollector,
  RejectionReason,
  SUBMIT_LIBRARY_TITLES_TOOL,
  SUBMIT_RECOMMENDATIONS_TOOL,
} from './media-card-collector';
import { SeenMediaTracker } from './seen-media-tracker';

describe('MediaCardCollector', () => {
  let tracker: SeenMediaTracker;
  let findLibraryKeys: jest.Mock;

  const item = (tmdbId: number, type = MediaType.MOVIE) => ({
    tmdbId,
    type,
    reason: `reason ${tmdbId}`,
  });

  const createCollector = (options: Partial<CardCollectorOptions> = {}) =>
    new MediaCardCollector(
      tracker,
      {
        source: CardSource.RECOMMENDATIONS,
        limit: DEFAULT_CARD_LIMIT,
        includeLibraryTitles: false,
        previouslyRecommended: new Set(['movie:2']),
        ...options,
      },
      findLibraryKeys,
    );

  beforeEach(() => {
    tracker = new SeenMediaTracker();
    findLibraryKeys = jest.fn().mockResolvedValue(new Set());
  });

  describe('recommendations', () => {
    it('should accept items seen in tool results and mark them as not in library', async () => {
      tracker.add(MediaType.MOVIE, 1);
      const collector = createCollector();

      const result = await collector.submit([item(1)]);

      expect(result).toEqual({
        accepted: [{ tmdbId: 1, type: MediaType.MOVIE }],
        rejected: [],
        remainingSlots: DEFAULT_CARD_LIMIT - 1,
        remainingSubmissions: MAX_CARD_SUBMISSIONS - 1,
      });
      expect(collector.cards).toEqual([{ ...item(1), inLibrary: false }]);
      expect(findLibraryKeys).toHaveBeenCalledWith([1]);
    });

    it('should reject ids that did not appear in tool results, matching on type', async () => {
      tracker.add(MediaType.TV, 1);
      const collector = createCollector();

      const result = await collector.submit([item(1, MediaType.MOVIE)]);

      expect(result.rejected).toEqual([
        {
          tmdbId: 1,
          type: MediaType.MOVIE,
          reason: RejectionReason.NOT_FROM_TOOL_RESULTS,
        },
      ]);
      expect(collector.cards).toEqual([]);
    });

    it('should reject titles already in the user lists by default', async () => {
      tracker.add(MediaType.MOVIE, 1);
      findLibraryKeys.mockResolvedValue(new Set(['movie:1']));

      const result = await createCollector().submit([item(1)]);

      expect(result.rejected[0].reason).toBe(RejectionReason.ALREADY_IN_LISTS);
    });

    it('should accept library titles marked as in library when allowed', async () => {
      tracker.add(MediaType.MOVIE, 1);
      findLibraryKeys.mockResolvedValue(new Set(['movie:1']));
      const collector = createCollector({ includeLibraryTitles: true });

      await collector.submit([item(1)]);

      expect(collector.cards).toEqual([{ ...item(1), inLibrary: true }]);
    });

    it('should reject titles recommended earlier', async () => {
      tracker.add(MediaType.MOVIE, 2);

      const result = await createCollector().submit([item(2)]);

      expect(result.rejected[0].reason).toBe(
        RejectionReason.ALREADY_RECOMMENDED,
      );
    });

    it('should reject duplicates within and across submissions', async () => {
      tracker.add(MediaType.MOVIE, 1);
      const collector = createCollector();

      const first = await collector.submit([item(1), item(1)]);
      const second = await collector.submit([item(1)]);

      expect(first.rejected[0].reason).toBe(RejectionReason.DUPLICATE);
      expect(second.rejected[0].reason).toBe(RejectionReason.DUPLICATE);
      expect(collector.cards).toHaveLength(1);
    });

    it('should stop accepting once the configured limit is reached', async () => {
      const limit = 3;
      const ids = [10, 11, 12, 13];
      ids.forEach((id) => tracker.add(MediaType.MOVIE, id));
      const collector = createCollector({ limit });

      const first = await collector.submit(
        ids.slice(0, 2).map((id) => item(id)),
      );
      const second = await collector.submit(ids.slice(2).map((id) => item(id)));

      expect(first.remainingSlots).toBe(1);
      expect(second.accepted).toEqual([{ tmdbId: 12, type: MediaType.MOVIE }]);
      expect(second.rejected[0].reason).toBe(RejectionReason.LIMIT_REACHED);
      expect(collector.cards.map((card) => card.tmdbId)).toEqual([10, 11, 12]);
    });

    it('should refuse submissions through the tool once none are left', async () => {
      tracker.add(MediaType.MOVIE, 1);
      const submitTool = createCollector().createTool();

      for (let i = 0; i < MAX_CARD_SUBMISSIONS; i++) {
        await submitTool.invoke({ items: [item(1)] });
      }
      const result = JSON.parse(await submitTool.invoke({ items: [item(1)] }));

      expect(result.error).toContain('No submissions left');
      expect(findLibraryKeys).toHaveBeenCalledTimes(MAX_CARD_SUBMISSIONS);
    });

    it('should expose the recommendations tool with the limit in its schema', async () => {
      tracker.add(MediaType.TV, 5);
      const submitTool = createCollector({ limit: 2 }).createTool();

      const result = JSON.parse(
        await submitTool.invoke({ items: [item(5, MediaType.TV)] }),
      );

      expect(submitTool.name).toBe(SUBMIT_RECOMMENDATIONS_TOOL);
      expect(result.accepted).toEqual([{ tmdbId: 5, type: MediaType.TV }]);
      await expect(
        submitTool.invoke({ items: [item(1), item(2), item(3)] }),
      ).rejects.toThrow();
    });

    it('should require a reason for recommendations', async () => {
      await expect(
        createCollector()
          .createTool()
          .invoke({ items: [{ tmdbId: 1, type: MediaType.MOVIE }] } as never),
      ).rejects.toThrow();
    });
  });

  describe('library titles', () => {
    const createLibraryCollector = () =>
      createCollector({ source: CardSource.LIBRARY });

    it('should accept only titles from the user lists, keeping the order', async () => {
      [1, 2, 3].forEach((id) => tracker.add(MediaType.MOVIE, id));
      findLibraryKeys.mockResolvedValue(new Set(['movie:3', 'movie:2']));
      const collector = createLibraryCollector();

      const result = await collector.submit([item(3), item(1), item(2)]);

      expect(result.rejected).toEqual([
        {
          tmdbId: 1,
          type: MediaType.MOVIE,
          reason: RejectionReason.NOT_IN_LISTS,
        },
      ]);
      expect(collector.cards.map((card) => card.tmdbId)).toEqual([3, 2]);
      expect(collector.cards.every((card) => card.inLibrary)).toBe(true);
    });

    it('should not apply the previously recommended filter', async () => {
      tracker.add(MediaType.MOVIE, 2);
      findLibraryKeys.mockResolvedValue(new Set(['movie:2']));

      const result = await createLibraryCollector().submit([item(2)]);

      expect(result.accepted).toEqual([{ tmdbId: 2, type: MediaType.MOVIE }]);
    });

    it('should expose the library tool with an optional reason', async () => {
      tracker.add(MediaType.MOVIE, 2);
      findLibraryKeys.mockResolvedValue(new Set(['movie:2']));
      const submitTool = createLibraryCollector().createTool();

      const result = JSON.parse(
        (await submitTool.invoke({
          items: [{ tmdbId: 2, type: MediaType.MOVIE }],
        } as never)) as string,
      );

      expect(submitTool.name).toBe(SUBMIT_LIBRARY_TITLES_TOOL);
      expect(result.accepted).toHaveLength(1);
    });
  });
});
