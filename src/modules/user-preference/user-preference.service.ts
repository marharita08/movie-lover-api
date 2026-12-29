import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { UserPreference } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { MAX_USER_PREFERENCES } from './const/user-preference-limits';

export enum PreferenceSaveStatus {
  SAVED = 'saved',
  DUPLICATE = 'duplicate',
  LIMIT_REACHED = 'limit_reached',
}

export interface PreferenceSaveResult {
  status: PreferenceSaveStatus;
  preference?: UserPreference;
}

const normalize = (text: string) =>
  text.trim().replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();

@Injectable()
@TraceCalls()
export class UserPreferenceService {
  constructor(
    @InjectRepository(UserPreference)
    private readonly userPreferenceRepository: Repository<UserPreference>,
    private readonly i18n: TranslationService,
  ) {}

  findAll(userId: string): Promise<UserPreference[]> {
    return this.userPreferenceRepository.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
  }

  /** Saves `text` unless an equal preference exists or the user reached the preference limit. */
  async add(userId: string, text: string): Promise<PreferenceSaveResult> {
    const preferences = await this.findAll(userId);
    const normalized = normalize(text);

    if (preferences.some((item) => normalize(item.text) === normalized)) {
      return { status: PreferenceSaveStatus.DUPLICATE };
    }

    if (preferences.length >= MAX_USER_PREFERENCES) {
      return { status: PreferenceSaveStatus.LIMIT_REACHED };
    }

    const preference = await this.userPreferenceRepository.save(
      this.userPreferenceRepository.create({ userId, text: text.trim() }),
    );

    return { status: PreferenceSaveStatus.SAVED, preference };
  }

  async delete(id: string, userId: string): Promise<void> {
    const result = await this.userPreferenceRepository.delete({ id, userId });

    if (!result.affected) {
      throw new NotFoundException(
        this.i18n.t(TranslationKeys.ERROR_PREFERENCE_NOT_FOUND, {
          args: { id },
        }),
      );
    }
  }
}
