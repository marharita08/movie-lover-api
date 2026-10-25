import { Controller, Get } from '@nestjs/common';

import { GetUser } from '../auth/decorators';

import { TasteProfileService } from './taste-profile.service';

@Controller('profile')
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
