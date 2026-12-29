import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO31661Alpha2,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { MAX_LIMIT } from 'src/const/max-limit';
import { MediaType } from 'src/entities';

export enum LibrarySortField {
  USER_RATING = 'userRating',
  DATE_RATED = 'dateRated',
  YEAR = 'year',
  TITLE = 'title',
  IMDB_RATING = 'imdbRating',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryLibraryDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  list?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  genre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  person?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  company?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  keyword?: string;

  @IsOptional()
  @IsISO31661Alpha2()
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  collection?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  minRating?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  maxRating?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  yearFrom?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  yearTo?: number;

  @IsOptional()
  @IsEnum(MediaType)
  type?: MediaType;

  @IsOptional()
  @IsEnum(LibrarySortField)
  sortBy?: LibrarySortField = LibrarySortField.USER_RATING;

  @IsOptional()
  @IsEnum(SortOrder)
  sortOrder?: SortOrder = SortOrder.DESC;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(MAX_LIMIT)
  limit?: number = 20;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}
