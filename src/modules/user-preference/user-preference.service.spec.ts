import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { UserPreference } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';

import {
  PreferenceSaveStatus,
  UserPreferenceService,
} from './user-preference.service';
import { MAX_USER_PREFERENCES } from './const/user-preference-limits';

describe('UserPreferenceService', () => {
  let service: UserPreferenceService;
  let repository: {
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
  };

  const userId = 'user-1';
  const existing = [{ id: 'pref-1', userId, text: "Doesn't like horror" }];

  beforeEach(async () => {
    repository = {
      find: jest.fn().mockResolvedValue(existing),
      create: jest.fn((data: Partial<UserPreference>) => data),
      save: jest.fn((data: Partial<UserPreference>) =>
        Promise.resolve({ id: 'pref-2', ...data }),
      ),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserPreferenceService,
        { provide: getRepositoryToken(UserPreference), useValue: repository },
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
      ],
    }).compile();

    service = module.get(UserPreferenceService);
  });

  afterEach(() => jest.clearAllMocks());

  it('should list preferences in creation order', async () => {
    await service.findAll(userId);

    expect(repository.find).toHaveBeenCalledWith({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
  });

  it('should save a new trimmed preference', async () => {
    const result = await service.add(userId, '  Watches with kids ');

    expect(repository.create).toHaveBeenCalledWith({
      userId,
      text: 'Watches with kids',
    });
    expect(result).toEqual({
      status: PreferenceSaveStatus.SAVED,
      preference: { id: 'pref-2', userId, text: 'Watches with kids' },
    });
  });

  it('should reject a duplicate that differs only in case, spacing or a trailing period', async () => {
    const result = await service.add(userId, "doesn't  like HORROR.");

    expect(result).toEqual({ status: PreferenceSaveStatus.DUPLICATE });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('should reject a new preference when the limit is reached', async () => {
    repository.find.mockResolvedValue(
      Array.from({ length: MAX_USER_PREFERENCES }, (_, index) => ({
        id: `pref-${index}`,
        text: `Fact ${index}`,
      })),
    );

    const result = await service.add(userId, 'Likes anime');

    expect(result).toEqual({ status: PreferenceSaveStatus.LIMIT_REACHED });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('should delete only the preference of the given user', async () => {
    await service.delete('pref-1', userId);

    expect(repository.delete).toHaveBeenCalledWith({ id: 'pref-1', userId });
  });

  it('should throw NotFoundException when nothing was deleted', async () => {
    repository.delete.mockResolvedValue({ affected: 0 });

    await expect(service.delete('pref-9', userId)).rejects.toThrow(
      NotFoundException,
    );
  });
});
