import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHash } from 'crypto';

import { TasteProfile } from 'src/entities';

import { AiService } from '../ai/ai.service';
import { LibraryToolsService } from '../list/library-tools.service';

import { TasteProfileService } from './taste-profile.service';

jest.mock('@langchain/google', () => ({ ChatGoogle: jest.fn() }));

describe('TasteProfileService', () => {
  let service: TasteProfileService;
  let repository: {
    findOne: jest.Mock;
    delete: jest.Mock;
    upsert: jest.Mock;
  };
  let libraryToolsService: {
    getLibraryProfile: jest.Mock;
    getRatingTrends: jest.Mock;
  };
  let aiService: { generateTasteProfile: jest.Mock };

  const userId = 'user-1';
  const library = { summary: { total: 3, ratedCount: 2, averageRating: 7 } };
  const trends = {
    byYear: [
      {
        period: '2025',
        ratedCount: 2,
        averageRating: 7,
        topGenres: ['Drama'],
      },
    ],
    recent: null,
  };
  const sourceHash = createHash('sha256')
    .update(JSON.stringify({ library, trends }))
    .digest('hex');

  beforeEach(async () => {
    repository = {
      findOne: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
      upsert: jest.fn(),
    };
    libraryToolsService = {
      getLibraryProfile: jest.fn().mockResolvedValue(library),
      getRatingTrends: jest.fn().mockResolvedValue(trends),
    };
    aiService = {
      generateTasteProfile: jest.fn().mockResolvedValue('Likes dramas'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasteProfileService,
        { provide: getRepositoryToken(TasteProfile), useValue: repository },
        { provide: LibraryToolsService, useValue: libraryToolsService },
        { provide: AiService, useValue: aiService },
      ],
    }).compile();

    service = module.get(TasteProfileService);
  });

  afterEach(() => jest.clearAllMocks());

  it('should generate and store a profile with the source hash', async () => {
    await service.regenerate(userId);

    expect(aiService.generateTasteProfile).toHaveBeenCalledWith({
      library,
      trends,
    });
    expect(repository.upsert).toHaveBeenCalledWith(
      {
        userId,
        text: 'Likes dramas',
        sourceHash,
        generatedAt: expect.any(Date),
      },
      ['userId'],
    );
  });

  it('should skip generation when the source hash did not change', async () => {
    repository.findOne.mockResolvedValue({ userId, sourceHash });

    await service.regenerate(userId);

    expect(aiService.generateTasteProfile).not.toHaveBeenCalled();
    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('should delete the profile when the library is empty', async () => {
    libraryToolsService.getLibraryProfile.mockResolvedValue({
      summary: { total: 0, ratedCount: 0, averageRating: null },
    });

    await service.regenerate(userId);

    expect(repository.delete).toHaveBeenCalledWith({ userId });
    expect(aiService.generateTasteProfile).not.toHaveBeenCalled();
  });

  it('should not store anything when generation fails', async () => {
    aiService.generateTasteProfile.mockRejectedValue(new Error('down'));

    await expect(service.regenerate(userId)).rejects.toThrow('down');
    expect(repository.upsert).not.toHaveBeenCalled();
  });
});
