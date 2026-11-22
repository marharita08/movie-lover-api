import { Controller, Delete, Get, Param, ParseUUIDPipe } from '@nestjs/common';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser } from '../auth/decorators';

import { UserPreferenceService } from './user-preference.service';

@Controller('preferences')
@TraceCalls()
export class UserPreferenceController {
  constructor(private readonly userPreferenceService: UserPreferenceService) {}

  @Get()
  findAll(@GetUser('id') userId: string) {
    return this.userPreferenceService.findAll(userId);
  }

  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.userPreferenceService.delete(id, userId);
  }
}
