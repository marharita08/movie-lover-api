/**
 * Fetches records in id-ordered batches starting after the last seen id and passes each batch to `handler`.
 *
 * @param fetchBatch Loads up to `batchSize` records with an id greater than `lastId` (all records when undefined).
 * @param handler Processes one batch.
 * @param batchSize Maximum number of records per batch.
 * @returns Total number of processed records.
 */
export const forEachBatch = async <T extends { id: string }>(
  fetchBatch: (lastId: string | undefined, batchSize: number) => Promise<T[]>,
  handler: (batch: T[]) => Promise<void>,
  batchSize = 20,
): Promise<number> => {
  let lastId: string | undefined;
  let total = 0;

  while (true) {
    const batch = await fetchBatch(lastId, batchSize);

    if (batch.length === 0) {
      break;
    }

    await handler(batch);

    total += batch.length;
    lastId = batch[batch.length - 1].id;

    if (batch.length < batchSize) {
      break;
    }
  }

  return total;
};
