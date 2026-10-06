import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsPositive,
} from 'class-validator';

import { MAX_LIMIT } from 'src/const/max-limit';

export class CheckInLibraryDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_LIMIT)
  @Type(() => Number)
  @IsInt({ each: true })
  @IsPositive({ each: true })
  tmdbIds: number[];
}
