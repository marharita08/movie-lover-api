import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  List,
  ListMediaItem,
  MediaItem,
  MediaPerson,
  Person,
} from 'src/entities';
import { CsvParserModule } from 'src/modules/csv-parser/csv-parser.module';
import { TmdbModule } from 'src/modules/tmdb/tmdb.module';

import { ListMediaItemModule } from '../list-media-item/list-media-item.module';
import {
  TASTE_PROFILE_JOB_OPTIONS,
  TASTE_PROFILE_QUEUE,
} from '../profile/const/taste-profile-queue';

import { LibraryToolsService } from './library-tools.service';
import { ListController } from './list.controller';
import { ListProcessor } from './list.processor';
import { ListService } from './list.service';
import { ListAnalyticsService } from './list-analytics.service';
import {
  LIST_PROCESSING_JOB_OPTIONS,
  LIST_PROCESSING_QUEUE,
} from './const/list-processing-queue';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      List,
      ListMediaItem,
      MediaItem,
      Person,
      MediaPerson,
    ]),
    TmdbModule,
    CsvParserModule,
    ListMediaItemModule,
    BullModule.registerQueue({
      name: LIST_PROCESSING_QUEUE,
      defaultJobOptions: LIST_PROCESSING_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: TASTE_PROFILE_QUEUE,
      defaultJobOptions: TASTE_PROFILE_JOB_OPTIONS,
    }),
  ],
  controllers: [ListController],
  providers: [
    ListService,
    ListAnalyticsService,
    LibraryToolsService,
    ListProcessor,
  ],
  exports: [ListService, LibraryToolsService],
})
export class ListModule {}
