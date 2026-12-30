import { Repository } from 'typeorm';

import { ListMediaItem } from 'src/entities';
import { MediaItemService } from 'src/modules/media-item/media-item.service';

import { ListMediaItemService } from './list-media-item.service';

describe('ListMediaItemService', () => {
  const update = jest.fn();
  const service = new ListMediaItemService(
    { update } as unknown as Repository<ListMediaItem>,
    {} as MediaItemService,
  );
  const row = { Const: 'tt1', Title: 'Title', Genres: 'Drama' };

  beforeEach(() => jest.clearAllMocks());

  it('should overwrite the rating, its date and the position', async () => {
    await service.update(
      'item-1',
      { ...row, 'Your Rating': '9', 'Date Rated': '2026-12-01' },
      3,
    );

    expect(update).toHaveBeenCalledWith('item-1', {
      userRating: 9,
      dateRated: new Date('2026-12-01'),
      position: 3,
    });
  });

  it.each([{ 'Your Rating': '', 'Date Rated': '' }, {}])(
    'should clear the stored rating when the row has %j',
    async (rating) => {
      await service.update('item-1', { ...row, ...rating }, 0);

      expect(update).toHaveBeenCalledWith('item-1', {
        userRating: null,
        dateRated: null,
        position: 0,
      });
    },
  );
});
