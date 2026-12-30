import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ListMediaItem } from 'src/entities';
import { MediaItemService } from 'src/modules/media-item/media-item.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack } from 'src/utils';

import { IMDBRow } from '../list/dto';

@Injectable()
@TraceCalls()
export class ListMediaItemService {
  private readonly logger = new Logger(ListMediaItemService.name);

  constructor(
    @InjectRepository(ListMediaItem)
    private readonly listMediaItemRepository: Repository<ListMediaItem>,
    private readonly mediaItemService: MediaItemService,
  ) {}

  async add(listId: string, row: IMDBRow, position: number) {
    try {
      const mediaItem = await this.mediaItemService.getOrCreate(row);

      const listMediaItem = this.listMediaItemRepository.create({
        listId,
        mediaItemId: mediaItem.id,
        ...this.parseRating(row),
        position,
      });

      await this.listMediaItemRepository.save(listMediaItem);
    } catch (error) {
      this.logger.error(
        `Error processing media item ${row.Const}: ${describeError(error)}`,
        errorStack(error),
      );
    }
  }

  /** Overwrites the rating, its date and the position, clearing the values absent from `row`. */
  async update(id: string, row: IMDBRow, position: number): Promise<void> {
    await this.listMediaItemRepository.update(id, {
      ...this.parseRating(row),
      position,
    });
  }

  private parseRating(
    row: IMDBRow,
  ): Pick<ListMediaItem, 'userRating' | 'dateRated'> {
    return {
      userRating: row['Your Rating'] ? parseInt(row['Your Rating']) : null,
      dateRated: row['Date Rated'] ? new Date(row['Date Rated']) : null,
    };
  }
}
