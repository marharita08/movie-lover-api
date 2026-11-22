import { ApiProperty, getSchemaPath } from '@nestjs/swagger';

import { MovieDto } from './movies-response.dto';
import { PersonResponseDto } from './person-response.dto';
import { MultiSearchMediaType } from './tmdb-multi-search-response.dto';
import { TvShowResponseDto } from './tv-show-response.dto';

export type MultiSearchResponseItem = (
  | MovieDto
  | TvShowResponseDto
  | PersonResponseDto
) & {
  mediaType: MultiSearchMediaType;
};

export class MultiSearchResponseDto {
  page: number;

  /** Movies, TV shows and people; `mediaType` tells which one each item is. */
  @ApiProperty({
    type: 'array',
    items: {
      allOf: [
        {
          oneOf: [
            { $ref: getSchemaPath(MovieDto) },
            { $ref: getSchemaPath(TvShowResponseDto) },
            { $ref: getSchemaPath(PersonResponseDto) },
          ],
        },
        {
          type: 'object',
          required: ['mediaType'],
          properties: {
            mediaType: {
              type: 'string',
              enum: Object.values(MultiSearchMediaType),
            },
          },
        },
      ],
    },
  })
  results: MultiSearchResponseItem[];

  totalPages: number;
  totalResults: number;
}
