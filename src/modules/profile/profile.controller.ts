import { Controller, Get } from '@nestjs/common';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';

import { TasteProfileService } from './taste-profile.service';

@Controller('profile')
@TraceCalls()
export class ProfileController {
  constructor(private readonly tasteProfileService: TasteProfileService) {}

  @Get()
  async getProfile(@GetUser('id') userId: string) {
    const profile = await this.tasteProfileService.findOne(userId);
    return profile
      ? { text: profile.text, generatedAt: profile.generatedAt }
      : null;
  }
}
