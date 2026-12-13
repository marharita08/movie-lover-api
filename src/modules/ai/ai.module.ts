import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ListModule } from '../list/list.module';
import { TmdbModule } from '../tmdb/tmdb.module';
import { UserPreferenceModule } from '../user-preference/user-preference.module';

import { AiService } from './ai.service';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { PreferenceAgentToolsService } from './tools/preference-agent-tools.service';
import { ThemeCandidatesService } from './tools/theme-candidates.service';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';

@Module({
  imports: [ConfigModule, TmdbModule, ListModule, UserPreferenceModule],
  providers: [
    AiService,
    TmdbAgentToolsService,
    LibraryAgentToolsService,
    PreferenceAgentToolsService,
    ThemeCandidatesService,
  ],
  exports: [AiService],
})
export class AiModule {}
