import { forEachBatch } from './for-each-batch';

type Row = { id: string };

const makeStore = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `id-${String(i + 1).padStart(3, '0')}`,
  }));

describe('forEachBatch', () => {
  it('should process every record even when handled records leave the result set', async () => {
    let store = makeStore(25);
    const processed: string[] = [];

    const fetchBatch = jest.fn(
      (lastId: string | undefined, batchSize: number) =>
        Promise.resolve(
          store
            .filter((row) => lastId === undefined || row.id > lastId)
            .slice(0, batchSize),
        ),
    );

    const total = await forEachBatch<Row>(
      fetchBatch,
      async (batch) => {
        processed.push(...batch.map((row) => row.id));
        const handledIds = new Set(batch.map((row) => row.id));
        store = store.filter((row) => !handledIds.has(row.id));
      },
      10,
    );

    expect(total).toBe(25);
    expect(processed).toEqual(makeStore(25).map((row) => row.id));
    expect(fetchBatch).toHaveBeenNthCalledWith(1, undefined, 10);
    expect(fetchBatch).toHaveBeenNthCalledWith(2, 'id-010', 10);
    expect(fetchBatch).toHaveBeenNthCalledWith(3, 'id-020', 10);
  });

  it('should stop when the first batch is empty', async () => {
    const handler = jest.fn();

    const total = await forEachBatch<Row>(() => Promise.resolve([]), handler);

    expect(total).toBe(0);
    expect(handler).not.toHaveBeenCalled();
  });

  it('should fetch the next batch after a full one', async () => {
    const fetchBatch = jest
      .fn()
      .mockResolvedValueOnce(makeStore(2))
      .mockResolvedValueOnce([]);

    const total = await forEachBatch<Row>(fetchBatch, jest.fn(), 2);

    expect(total).toBe(2);
    expect(fetchBatch).toHaveBeenCalledTimes(2);
  });
});
