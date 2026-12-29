import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  FindOptionsWhere,
  In,
  MoreThan,
  QueryFailedError,
  Repository,
} from 'typeorm';

import { CLEANUP_SAFETY_BUFFER_MS } from 'src/const/cleanup-safety-buffer';
import { PG_UNIQUE_VIOLATION } from 'src/const/pg-error-codes';
import { MediaItem, MediaType, PersonRole } from 'src/entities';
import { MediaPersonService } from 'src/modules/media-person/media-person.service';
import { TmdbService } from 'src/modules/tmdb/tmdb.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack, forEachBatch } from 'src/utils';

import { IMDBRow } from '../list/dto';

@Injectable()
@TraceCalls()
export class MediaItemService {
  private readonly logger = new Logger(MediaItemService.name);

  constructor(
    @InjectRepository(MediaItem)
    private readonly mediaItemRepository: Repository<MediaItem>,
    private readonly tmdbService: TmdbService,
    private readonly mediaPersonService: MediaPersonService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async updateActiveMedia() {
    this.logger.log('Starting daily update of active media items');

    try {
      await this.updateActiveTVShows();
      await this.updateActiveMovies();

      this.logger.log('Completed daily update of active media items');
    } catch (error) {
      this.logger.error(
        `Error in updateActiveMedia cron job: ${describeError(error)}`,
        errorStack(error),
      );
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanupOrphanedMediaItems() {
    this.logger.log('Starting cleanup of orphaned media items');

    try {
      const cutoffDate = new Date(Date.now() - CLEANUP_SAFETY_BUFFER_MS);

      const orphanedMediaItems = await this.mediaItemRepository
        .createQueryBuilder('mediaItem')
        .leftJoin('mediaItem.listMediaItems', 'listMediaItem')
        .where('listMediaItem.id IS NULL')
        .andWhere('mediaItem.createdAt < :cutoffDate', { cutoffDate })
        .getMany();

      this.logger.log(
        `Found ${orphanedMediaItems.length} orphaned media items to delete`,
      );

      if (orphanedMediaItems.length > 0) {
        const orphanedIds = orphanedMediaItems.map((item) => item.id);

        await this.mediaItemRepository.delete(orphanedIds);

        this.logger.log(
          `Successfully deleted ${orphanedMediaItems.length} orphaned media items`,
        );
      }

      this.logger.log('Completed cleanup of orphaned media items');
    } catch (error) {
      this.logger.error(
        `Error in cleanupOrphanedMediaItems cron job: ${describeError(error)}`,
        errorStack(error),
      );
    }
  }

  @Cron(CronExpression.EVERY_3_HOURS)
  async updateHotTVShows() {
    this.logger.log('Updating HOT TV shows');

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const totalProcessed = await this.forEachMediaItemBatch(
      {
        type: MediaType.TV,
        status: In(['Returning Series', 'In Production']),
        nextEpisodeAirDate: Between(yesterday, tomorrow),
      },
      (tvShow) => this.updateSingleShow(tvShow),
    );

    this.logger.log(`Completed HOT update: ${totalProcessed}`);
  }

  @Cron(CronExpression.EVERY_WEEK)
  async updatePlannedTVShows() {
    this.logger.log('Updating PLANNED TV shows');

    const totalProcessed = await this.forEachMediaItemBatch(
      {
        type: MediaType.TV,
        status: 'Planned',
      },
      (tvShow) => this.updateSingleShow(tvShow),
    );

    this.logger.log(`Completed PLANNED update: ${totalProcessed}`);
  }

  private async updateActiveTVShows() {
    this.logger.log('Updating ACTIVE TV shows');

    const totalProcessed = await this.forEachMediaItemBatch(
      {
        type: MediaType.TV,
        status: In(['Returning Series', 'In Production']),
      },
      (tvShow) => this.updateSingleShow(tvShow),
    );

    this.logger.log(`Completed ACTIVE update: ${totalProcessed}`);
  }

  private async updateSingleShow(tvShow: MediaItem) {
    try {
      if (!tvShow.tmdbId) {
        this.logger.warn(`TV show ${tvShow.id} has no TMDB ID, skipping`);
        return;
      }

      const details = await this.tmdbService.getTVShowDetails(tvShow.tmdbId);

      tvShow.status = details.status;
      tvShow.posterPath = details.posterPath;
      tvShow.numberOfEpisodes = details.numberOfEpisodes;
      tvShow.nextEpisodeAirDate = details.nextEpisodeToAir?.airDate
        ? new Date(details.nextEpisodeToAir.airDate)
        : null;
      tvShow.lastSyncAt = new Date();

      await this.mediaItemRepository.save(tvShow);

      this.logger.log(`Updated TV show ${tvShow.title} (ID: ${tvShow.id})`);
    } catch (error) {
      this.logger.error(
        `Error updating TV show ${tvShow.id} (${tvShow.title})`,
        error,
      );
    }
  }

  private async updateActiveMovies() {
    this.logger.log('Updating active movies');

    const totalProcessed = await this.forEachMediaItemBatch(
      {
        type: MediaType.MOVIE,
        status: In(['Rumored', 'Planned', 'In Production', 'Post Production']),
      },
      (movie) => this.updateSingleMovie(movie),
    );

    this.logger.log(`Completed updating ${totalProcessed} movies`);
  }

  private async updateSingleMovie(movie: MediaItem) {
    try {
      if (!movie.tmdbId) {
        this.logger.warn(`Movie ${movie.id} has no TMDB ID, skipping`);
        return;
      }

      const movieDetails = await this.tmdbService.movieDetails(movie.tmdbId);

      movie.status = movieDetails.status;
      movie.lastSyncAt = new Date();

      await this.mediaItemRepository.save(movie);

      this.logger.log(
        `Updated movie ${movie.title} (ID: ${movie.id}) - Status: ${movie.status}`,
      );
    } catch (error) {
      this.logger.error(
        `Error updating movie ${movie.id} (${movie.title}):`,
        error,
      );
    }
  }

  private forEachMediaItemBatch(
    where: FindOptionsWhere<MediaItem>,
    handler: (mediaItem: MediaItem) => Promise<void>,
  ): Promise<number> {
    return forEachBatch(
      (lastId, take) =>
        this.mediaItemRepository.find({
          where: { ...where, ...(lastId && { id: MoreThan(lastId) }) },
          order: { id: 'ASC' },
          take,
        }),
      async (batch) => {
        await Promise.all(batch.map(handler));
      },
    );
  }

  async getOrCreate(row: IMDBRow) {
    const existingMediaItem = await this.mediaItemRepository.findOne({
      where: { imdbId: row.Const },
    });

    if (existingMediaItem) {
      return existingMediaItem;
    }

    const mediaItem = this.mediaItemRepository.create({
      imdbId: row.Const,
      title: row.Title,
      type: this.parseMediaType(row['Title Type']),
      genres: row.Genres ? row.Genres.split(',').map((g) => g.trim()) : [],
      year: row.Year ? parseInt(row.Year) : null,
      imdbRating: row['IMDb Rating'] ? parseFloat(row['IMDb Rating']) : null,
      runtime: row['Runtime (mins)'] ? parseInt(row['Runtime (mins)']) : null,
      lastSyncAt: new Date(),
    });

    const tmdbData = await this.tmdbService.findMediaByImdbId(row.Const);

    if (!tmdbData) {
      return (await this.saveOrGetExisting(mediaItem)).mediaItem;
    }

    mediaItem.type = tmdbData.type;
    mediaItem.tmdbId = tmdbData.data.id;
    mediaItem.posterPath = tmdbData.data.posterPath;
    if (mediaItem.type === MediaType.MOVIE) {
      try {
        const movieDetails = await this.tmdbService.movieDetails(
          tmdbData.data.id,
        );
        mediaItem.countries = movieDetails.productionCountries.map(
          (country) => country.iso31661,
        );
        mediaItem.companies = movieDetails.productionCompanies.map(
          (company) => company.name,
        );
        mediaItem.keywords = movieDetails.keywords.map(
          (keyword) => keyword.name,
        );
        mediaItem.collectionId = movieDetails.belongsToCollection?.id ?? null;
        mediaItem.collectionName =
          movieDetails.belongsToCollection?.name ?? null;
        mediaItem.originalLanguage = movieDetails.originalLanguage;
        mediaItem.status = movieDetails.status;
      } catch (error) {
        this.logger.error(
          `Error getting movie details for ${row.Const}:`,
          error,
        );
      }
    }
    if (mediaItem.type === MediaType.TV) {
      try {
        const tvShowDetails = await this.tmdbService.getTVShowDetails(
          tmdbData.data.id,
        );
        mediaItem.countries = tvShowDetails.productionCountries.map(
          (country) => country.iso31661,
        );
        mediaItem.companies = tvShowDetails.productionCompanies.map(
          (company) => company.name,
        );
        mediaItem.keywords = tvShowDetails.keywords.map(
          (keyword) => keyword.name,
        );
        mediaItem.originalLanguage = tvShowDetails.originalLanguage;
        mediaItem.status = tvShowDetails.status;
        mediaItem.numberOfEpisodes = tvShowDetails.numberOfEpisodes;
        mediaItem.nextEpisodeAirDate = tvShowDetails.nextEpisodeToAir?.airDate
          ? new Date(tvShowDetails.nextEpisodeToAir.airDate)
          : null;
      } catch (error) {
        this.logger.error(
          `Error getting TV show details for ${row.Const}:`,
          error,
        );
      }
    }

    const { mediaItem: savedMediaItem, isCreated } =
      await this.saveOrGetExisting(mediaItem);

    if (!isCreated) {
      return savedMediaItem;
    }

    const credits =
      tmdbData.type === MediaType.MOVIE
        ? await this.tmdbService.getMovieCredits(tmdbData.data.id)
        : await this.tmdbService.getTVShowCredits(tmdbData.data.id);

    if (credits) {
      const directors = this.tmdbService.getDirectors(credits);
      await this.mediaPersonService.saveAll(
        savedMediaItem.id,
        directors,
        PersonRole.DIRECTOR,
      );

      const topActors = this.tmdbService.getTopActors(credits, 7);
      await this.mediaPersonService.saveAll(
        savedMediaItem.id,
        topActors,
        PersonRole.ACTOR,
      );
    }

    return savedMediaItem;
  }

  /** Saves `mediaItem`, or returns the already stored item with the same `imdbId` if it was inserted concurrently. */
  private async saveOrGetExisting(
    mediaItem: MediaItem,
  ): Promise<{ mediaItem: MediaItem; isCreated: boolean }> {
    try {
      return {
        mediaItem: await this.mediaItemRepository.save(mediaItem),
        isCreated: true,
      };
    } catch (error) {
      if (!this.isUniqueViolation(error)) {
        throw error;
      }

      const existingMediaItem = await this.mediaItemRepository.findOne({
        where: { imdbId: mediaItem.imdbId },
      });

      if (!existingMediaItem) {
        throw error;
      }

      return { mediaItem: existingMediaItem, isCreated: false };
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string } | undefined)?.code ===
        PG_UNIQUE_VIOLATION
    );
  }

  private parseMediaType(titleType?: string): MediaType {
    const type = titleType?.toLowerCase();

    if (type?.includes('tv') || type?.includes('series')) {
      return MediaType.TV;
    }

    return MediaType.MOVIE;
  }
}
