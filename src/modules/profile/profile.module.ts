import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TasteProfile } from 'src/entities';

import { AiModule } from '../ai/ai.module';
import { ListModule } from '../list/list.module';

import { ProfileController } from './profile.controller';
import { TasteProfileProcessor } from './taste-profile.processor';
import { TasteProfileService } from './taste-profile.service';
import {
  TASTE_PROFILE_JOB_OPTIONS,
  TASTE_PROFILE_QUEUE,
} from './const/taste-profile-queue';

@Module({
  imports: [
    TypeOrmModule.forFeature([TasteProfile]),
    BullModule.registerQueue({
      name: TASTE_PROFILE_QUEUE,
      defaultJobOptions: TASTE_PROFILE_JOB_OPTIONS,
    }),
    AiModule,
    ListModule,
  ],
  controllers: [ProfileController],
  providers: [TasteProfileService, TasteProfileProcessor],
  exports: [TasteProfileService],
})
export class ProfileModule {}
