import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';

import { TasteProfile } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { AiService } from '../ai/ai.service';
import { TasteProfileSourceDto } from '../ai/dto/taste-profile-source.dto';
import { LibraryToolsService } from '../list/library-tools.service';

@Injectable()
@TraceCalls()
export class TasteProfileService {
  constructor(
    @InjectRepository(TasteProfile)
    private readonly tasteProfileRepository: Repository<TasteProfile>,
    private readonly libraryToolsService: LibraryToolsService,
    private readonly aiService: AiService,
  ) {}

  findOne(userId: string): Promise<TasteProfile | null> {
    return this.tasteProfileRepository.findOne({
      where: { userId },
      select: { userId: true, text: true, generatedAt: true },
    });
  }

  /** Regenerates the stored profile when the library data changed, or deletes it when the library is empty. */
  async regenerate(userId: string): Promise<void> {
    const [library, trends] = await Promise.all([
      this.libraryToolsService.getLibraryProfile(userId),
      this.libraryToolsService.getRatingTrends(userId),
    ]);

    if (library.summary.total === 0) {
      await this.tasteProfileRepository.delete({ userId });
      return;
    }

    const source: TasteProfileSourceDto = { library, trends };
    const sourceHash = createHash('sha256')
      .update(JSON.stringify(source))
      .digest('hex');
    const existing = await this.tasteProfileRepository.findOne({
      where: { userId },
      select: { userId: true, sourceHash: true },
    });

    if (existing?.sourceHash === sourceHash) {
      return;
    }

    const text = await this.aiService.generateTasteProfile(source);

    await this.tasteProfileRepository.upsert(
      { userId, text, sourceHash, generatedAt: new Date() },
      ['userId'],
    );
  }
}
