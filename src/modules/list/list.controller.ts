import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';

import { MAX_UPLOAD_FILE_SIZE_BYTES } from 'src/const/max-upload-file-size';
import { GetUser } from 'src/modules/auth/decorators';
import { ApiCountsResponse } from 'src/swagger/api-counts-response.decorator';
import { ACCESS_TOKEN_AUTH } from 'src/swagger/setup-swagger';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { AuthUserDto } from '../auth/dto';

import {
  AmountStatsResponseDto,
  CreateListDto,
  GetListsQueryDto,
  GetMediaItemsQueryDto,
  GetPersonStatsQuery,
  GetRatingStatsQueryDto,
  ListMediaItemsResponseDto,
  ListResponseDto,
  ListsPageResponseDto,
  PersonStatsResponseDto,
  UpcomingTvShowsResponseDto,
  UpdateListDto,
} from './dto';
import { ListService } from './list.service';
import { ListAnalyticsService } from './list-analytics.service';
import { CsvFileValidator } from './validators/csv-file.validator';

@ApiTags('list')
@ApiBearerAuth(ACCESS_TOKEN_AUTH)
@Controller('list')
@TraceCalls()
export class ListController {
  constructor(
    private readonly listService: ListService,
    private readonly listAnalyticsService: ListAnalyticsService,
  ) {}

  /** Creates a list from an IMDb CSV export and queues its items for processing. */
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'file'],
      properties: {
        name: { type: 'string' },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE_BYTES },
    }),
  )
  create(
    @Body() dto: CreateListDto,
    @UploadedFile(
      new ParseFilePipe({
        validators: [new CsvFileValidator()],
      }),
    )
    file: Express.Multer.File,
    @GetUser() user: AuthUserDto,
  ): Promise<ListResponseDto> {
    return this.listService.create(dto, file, user);
  }

  /** Returns the user's lists, paginated and filtered by name and status. */
  @Get()
  findAll(
    @Query() query: GetListsQueryDto,
    @GetUser('id') userId: string,
  ): Promise<ListsPageResponseDto> {
    return this.listService.findAll(query, userId);
  }

  /** Returns one of the user's lists. */
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<ListResponseDto> {
    return this.listService.findOne(id, userId);
  }

  /** Renames one of the user's lists and/or queues merging an IMDb CSV export into it. */
  @Patch(':id')
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE_BYTES },
    }),
  )
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateListDto,
    @UploadedFile(
      new ParseFilePipe({
        fileIsRequired: false,
        validators: [new CsvFileValidator()],
      }),
    )
    file: Express.Multer.File | undefined,
    @GetUser('id') userId: string,
  ): Promise<ListResponseDto> {
    return this.listService.update(id, dto, file, userId);
  }

  /** Deletes one of the user's lists. */
  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<void> {
    return this.listService.delete(id, userId);
  }

  /** Returns the number of list items per genre. */
  @Get(':id/genre/stats')
  @ApiCountsResponse('Item count per genre', { Drama: 12, Comedy: 7 })
  getGenreStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<Record<string, number>> {
    return this.listAnalyticsService.getGenreAnalytics({ userId, listId: id });
  }

  /** Returns directors or actors of the list items with their item counts, paginated. */
  @Get(':id/person/stats')
  getPersonStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetPersonStatsQuery,
    @GetUser('id') userId: string,
  ): Promise<PersonStatsResponseDto> {
    return this.listAnalyticsService.getPersonsAnalytics(
      { userId, listId: id },
      query,
    );
  }

  /** Returns the list items in list order, paginated and searchable by title. */
  @Get(':id/media')
  getMediaItems(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetMediaItemsQueryDto,
    @GetUser('id') userId: string,
  ): Promise<ListMediaItemsResponseDto> {
    return this.listAnalyticsService.getMediaItems(id, userId, query);
  }

  /** Returns the number of movies and TV shows in the list. */
  @Get(':id/media-type/stats')
  @ApiCountsResponse('Item count per media type', { movie: 30, tv: 5 })
  getMediaTypeStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<Record<string, number>> {
    return this.listAnalyticsService.getMediaTypeStats({ userId, listId: id });
  }

  /** Returns the number of rated list items per user rating from 1 to 10. */
  @Get(':id/rating/stats')
  @ApiCountsResponse('Item count per user rating', { '1': 0, '8': 4, '10': 2 })
  getRatingStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetRatingStatsQueryDto,
    @GetUser('id') userId: string,
  ): Promise<Record<number, number>> {
    return this.listAnalyticsService.getRatingStats(
      { userId, listId: id },
      query,
    );
  }

  /** Returns the distinct genres of the list items, sorted alphabetically. */
  @Get(':id/genres')
  getGenres(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<string[]> {
    return this.listAnalyticsService.getGenres({ userId, listId: id });
  }

  /** Returns the distinct release years of the list items, ascending. */
  @Get(':id/years')
  getYears(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<number[]> {
    return this.listAnalyticsService.getYears({ userId, listId: id });
  }

  /** Returns the number of list items per release year. */
  @Get(':id/years/stats')
  @ApiCountsResponse('Item count per release year', { '1999': 3, '2024': 6 })
  getYearsStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<Record<string, number>> {
    return this.listAnalyticsService.getYearsAnalytics({ userId, listId: id });
  }

  /** Returns the item count and the total runtime of the list. */
  @Get(':id/amount/stats')
  getAmountStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<AmountStatsResponseDto> {
    return this.listAnalyticsService.getAmountStats({ userId, listId: id });
  }

  /** Returns TV shows of the list with an upcoming episode, soonest first, paginated. */
  @Get(':id/tv/upcoming')
  getUpcomingTvShows(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
    @Query() query: GetMediaItemsQueryDto,
  ): Promise<UpcomingTvShowsResponseDto> {
    return this.listAnalyticsService.getUpcomingTVShows(
      { userId, listId: id },
      query,
    );
  }

  /** Returns the number of list items per production country. */
  @Get(':id/country/stats')
  @ApiCountsResponse('Item count per country', { 'United States': 20 })
  getCountryStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<Record<string, number>> {
    return this.listAnalyticsService.getCountryAnalytics({
      userId,
      listId: id,
    });
  }

  /** Returns the number of list items per production company, top 40. */
  @Get(':id/company/stats')
  @ApiCountsResponse('Item count per production company', { A24: 4 })
  getCompanyStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ): Promise<Record<string, number>> {
    return this.listAnalyticsService.getCompanyAnalytics({
      userId,
      listId: id,
    });
  }
}
