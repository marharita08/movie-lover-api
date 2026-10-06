import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';

import { GetUser } from 'src/modules/auth/decorators';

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

@Controller('list')
export class ListController {
  constructor(
    private readonly listService: ListService,
    private readonly listAnalyticsService: ListAnalyticsService,
  ) {}

  @Post()
  create(@Body() dto: CreateListDto, @GetUser() user: UserDto) {
    return this.listService.create(dto, user);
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
