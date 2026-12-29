import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { ACCESS_TOKEN_AUTH } from 'src/swagger/setup-swagger';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';

import { TasteProfileService } from './taste-profile.service';
import { TasteProfileResponseDto } from './dto/taste-profile-response.dto';

@ApiTags('profile')
@ApiBearerAuth(ACCESS_TOKEN_AUTH)
@Controller('profile')
@TraceCalls()
export class ProfileController {
  constructor(private readonly tasteProfileService: TasteProfileService) {}

  /** Returns the user's taste profile, or null if it has not been generated yet. */
  @Get()
  async getProfile(
    @GetUser('id') userId: string,
  ): Promise<TasteProfileResponseDto | null> {
    const profile = await this.tasteProfileService.findOne(userId);
    return profile
      ? { text: profile.text, generatedAt: profile.generatedAt }
      : null;
  }
}
