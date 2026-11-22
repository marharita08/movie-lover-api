import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import { ApiExtraModels, ApiQuery, ApiTags } from '@nestjs/swagger';

import { Language } from 'src/entities';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { Public } from '../auth/decorators';

import {
  DiscoverMoviesQueryDto,
  MovieDetailsResponseDto,
  MovieDto,
  MoviesResponseDto,
  MultiSearchQueryDto,
  MultiSearchResponseDto,
  PersonResponseDto,
  TvShowDetailsResponseDto,
  TvShowResponseDto,
} from './dto';
import { TmdbService } from './tmdb.service';

@ApiTags('tmdb')
@ApiExtraModels(MovieDto, TvShowResponseDto, PersonResponseDto)
@Controller('tmdb')
@Public()
@TraceCalls()
export class TmdbController {
  constructor(private readonly tmdbService: TmdbService) {}

  /** Returns a page of TMDB movies matching the discover filters. */
  @Get('discover/movie')
  async discoverMovies(
    @Query() query: DiscoverMoviesQueryDto,
  ): Promise<MoviesResponseDto> {
    return this.tmdbService.discoverMovies(query);
  }

  /** Returns TMDB details of a movie, including keywords. */
  @Get('movie/:id')
  @ApiQuery({ name: 'language', enum: Language, required: false })
  async getMovieDetails(
    @Param('id') id: string,
    @Query('language') language?: Language,
  ): Promise<MovieDetailsResponseDto> {
    const idNumber = Number(id);
    if (Number.isNaN(idNumber)) {
      throw new BadRequestException('Invalid movie ID');
    }
    return this.tmdbService.movieDetails(idNumber, language);
  }

  /** Returns TMDB details of a TV show, including seasons and keywords. */
  @Get('tv/:id')
  @ApiQuery({ name: 'language', enum: Language, required: false })
  async getTvShowDetails(
    @Param('id') id: string,
    @Query('language') language?: Language,
  ): Promise<TvShowDetailsResponseDto> {
    const idNumber = Number(id);
    if (Number.isNaN(idNumber)) {
      throw new BadRequestException('Invalid TV show ID');
    }
    return this.tmdbService.getTVShowDetails(idNumber, language);
  }

  /** Returns TMDB details of a person. */
  @Get('person/:id')
  @ApiQuery({ name: 'language', enum: Language, required: false })
  async getPerson(
    @Param('id') id: string,
    @Query('language') language?: Language,
  ): Promise<PersonResponseDto> {
    const idNumber = Number(id);
    if (Number.isNaN(idNumber)) {
      throw new BadRequestException('Invalid person ID');
    }
    return this.tmdbService.getPerson(idNumber, language);
  }

  /** Searches TMDB movies, TV shows and people by a text query. */
  @Get('search/multi')
  async multiSearch(
    @Query() query: MultiSearchQueryDto,
  ): Promise<MultiSearchResponseDto> {
    return this.tmdbService.multiSearch(query);
  }
}
