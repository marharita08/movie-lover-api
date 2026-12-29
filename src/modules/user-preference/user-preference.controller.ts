import { Controller, Delete, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { ACCESS_TOKEN_AUTH } from 'src/swagger/setup-swagger';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';

import { UserPreferenceService } from './user-preference.service';
import { UserPreferenceResponseDto } from './dto/user-preference-response.dto';

@ApiTags('preferences')
@ApiBearerAuth(ACCESS_TOKEN_AUTH)
@Controller('preferences')
@TraceCalls()
export class UserPreferenceController {
  constructor(private readonly userPreferenceService: UserPreferenceService) {}

  /** Returns the taste preferences the assistant saved for the user. */
  @Get()
  findAll(@GetUser('id') userId: string): Promise<UserPreferenceResponseDto[]> {
    return this.userPreferenceService.findAll(userId);
  }

  /** Deletes one of the user's saved preferences. */
  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<void> {
    return this.userPreferenceService.delete(id, userId);
  }
}
