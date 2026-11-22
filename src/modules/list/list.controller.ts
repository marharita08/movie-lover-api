import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { MAX_UPLOAD_FILE_SIZE_BYTES } from 'src/const/max-upload-file-size';
import { GetUser } from 'src/modules/auth/decorators';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { UserDto } from '../user/dto';

import {
  CreateListDto,
  GetListsQueryDto,
  GetMediaItemsQueryDto,
  GetPersonStatsQuery,
  GetRatingStatsQueryDto,
} from './dto';
import { ListService } from './list.service';
import { ListAnalyticsService } from './list-analytics.service';
import { CsvFileValidator } from './validators/csv-file.validator';

@Controller('list')
@TraceCalls()
export class ListController {
  constructor(
    private readonly listService: ListService,
    private readonly listAnalyticsService: ListAnalyticsService,
  ) {}

  @Post()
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
    @GetUser() user: UserDto,
  ) {
    return this.listService.create(dto, file, user);
  }

  @Get()
  findAll(@Query() query: GetListsQueryDto, @GetUser('id') userId: string) {
    return this.listService.findAll(query, userId);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listService.findOne(id, userId);
  }

  @Delete(':id')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listService.delete(id, userId);
  }

  @Get(':id/genre/stats')
  getGenreStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getGenreAnalytics({ userId, listId: id });
  }

  @Get(':id/person/stats')
  getPersonStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetPersonStatsQuery,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getPersonsAnalytics(
      { userId, listId: id },
      query,
    );
  }

  @Get(':id/media')
  getMediaItems(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetMediaItemsQueryDto,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getMediaItems(id, userId, query);
  }

  @Get(':id/media-type/stats')
  getMediaTypeStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getMediaTypeStats({ userId, listId: id });
  }

  @Get(':id/rating/stats')
  getRatingStats(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GetRatingStatsQueryDto,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getRatingStats(
      { userId, listId: id },
      query,
    );
  }

  @Get(':id/genres')
  getGenres(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getGenres({ userId, listId: id });
  }

  @Get(':id/years')
  getYears(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getYears({ userId, listId: id });
  }

  @Get(':id/years/stats')
  getYearsStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getYearsAnalytics({ userId, listId: id });
  }

  @Get(':id/amount/stats')
  getAmountStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getAmountStats({ userId, listId: id });
  }

  @Get(':id/tv/upcoming')
  getUpcomingTvShows(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
    @Query() query: GetMediaItemsQueryDto,
  ) {
    return this.listAnalyticsService.getUpcomingTVShows(
      { userId, listId: id },
      query,
    );
  }

  @Get(':id/country/stats')
  getCountryStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getCountryAnalytics({
      userId,
      listId: id,
    });
  }

  @Get(':id/company/stats')
  getCompanyStats(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.listAnalyticsService.getCompanyAnalytics({
      userId,
      listId: id,
    });
  }
}
