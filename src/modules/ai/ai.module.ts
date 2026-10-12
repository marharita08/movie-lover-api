import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ListModule } from '../list/list.module';
import { TmdbModule } from '../tmdb/tmdb.module';

import { AiService } from './ai.service';
import { LibraryAgentToolsService } from './tools/library-agent-tools.service';
import { TmdbAgentToolsService } from './tools/tmdb-agent-tools.service';

@Module({
  imports: [ConfigModule, TmdbModule, ListModule],
  providers: [AiService, TmdbAgentToolsService, LibraryAgentToolsService],
  exports: [AiService],
})
export class AiModule {}
