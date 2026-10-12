import { MediaType } from 'src/entities';

import {
  MAX_RECOMMENDATION_SUBMISSIONS,
  MAX_RECOMMENDATIONS,
} from '../const/const';

import {
  RecommendationCollector,
  RejectionReason,
} from './recommendation-collector';
import { SeenMediaTracker } from './seen-media-tracker';

describe('RecommendationCollector', () => {
  let tracker: SeenMediaTracker;
  let findLibraryKeys: jest.Mock;
  let collector: RecommendationCollector;

  const item = (tmdbId: number, type = MediaType.MOVIE) => ({
    tmdbId,
    type,
    reason: `reason ${tmdbId}`,
  });

  beforeEach(() => {
    tracker = new SeenMediaTracker();
    findLibraryKeys = jest.fn().mockResolvedValue(new Set());
    collector = new RecommendationCollector(
      tracker,
      new Set(['movie:2']),
      findLibraryKeys,
    );
  });

  it('should accept items seen in tool results', async () => {
    tracker.add(MediaType.MOVIE, 1);

    const result = await collector.submit([item(1)]);

    expect(result).toEqual({
      accepted: [{ tmdbId: 1, type: MediaType.MOVIE }],
      rejected: [],
      remainingSubmissions: MAX_RECOMMENDATION_SUBMISSIONS - 1,
    });
    expect(collector.recommendations).toEqual([item(1)]);
    expect(findLibraryKeys).toHaveBeenCalledWith([1]);
  });

  it('should reject ids that did not appear in tool results, matching on type', async () => {
    tracker.add(MediaType.TV, 1);

    const result = await collector.submit([item(1, MediaType.MOVIE)]);

    expect(result.rejected).toEqual([
      {
        tmdbId: 1,
        type: MediaType.MOVIE,
        reason: RejectionReason.NOT_FROM_TOOL_RESULTS,
      },
    ]);
    expect(collector.recommendations).toEqual([]);
  });

  it('should reject titles already in the user lists', async () => {
    tracker.add(MediaType.MOVIE, 1);
    findLibraryKeys.mockResolvedValue(new Set(['movie:1']));

    const result = await collector.submit([item(1)]);

    expect(result.rejected[0].reason).toBe(RejectionReason.ALREADY_IN_LISTS);
  });

  it('should reject titles recommended earlier', async () => {
    tracker.add(MediaType.MOVIE, 2);

    const result = await collector.submit([item(2)]);

    expect(result.rejected[0].reason).toBe(RejectionReason.ALREADY_RECOMMENDED);
  });

  it('should reject duplicates within and across submissions', async () => {
    tracker.add(MediaType.MOVIE, 1);

    const first = await collector.submit([item(1), item(1)]);
    const second = await collector.submit([item(1)]);

    expect(first.rejected[0].reason).toBe(RejectionReason.DUPLICATE);
    expect(second.rejected[0].reason).toBe(RejectionReason.DUPLICATE);
    expect(collector.recommendations).toHaveLength(1);
  });

  it('should stop accepting once the recommendation limit is reached', async () => {
    const ids = Array.from(
      { length: MAX_RECOMMENDATIONS + 1 },
      (_, i) => i + 10,
    );
    ids.forEach((id) => tracker.add(MediaType.MOVIE, id));

    await collector.submit(
      ids.slice(0, MAX_RECOMMENDATIONS).map((id) => item(id)),
    );
    const result = await collector.submit([item(ids[MAX_RECOMMENDATIONS])]);

    expect(result.rejected[0].reason).toBe(RejectionReason.LIMIT_REACHED);
    expect(collector.recommendations).toHaveLength(MAX_RECOMMENDATIONS);
  });

  it('should refuse submissions through the tool once none are left', async () => {
    tracker.add(MediaType.MOVIE, 1);
    const submitTool = collector.createTool();

    for (let i = 0; i < MAX_RECOMMENDATION_SUBMISSIONS; i++) {
      await submitTool.invoke({ items: [item(1)] });
    }
    const result = JSON.parse(await submitTool.invoke({ items: [item(1)] }));

    expect(result.error).toContain('No submissions left');
    expect(findLibraryKeys).toHaveBeenCalledTimes(
      MAX_RECOMMENDATION_SUBMISSIONS,
    );
  });

  it('should return a serialized submission result from the tool', async () => {
    tracker.add(MediaType.TV, 5);

    const result = JSON.parse(
      await collector.createTool().invoke({ items: [item(5, MediaType.TV)] }),
    );

    expect(result.accepted).toEqual([{ tmdbId: 5, type: MediaType.TV }]);
  });
});
