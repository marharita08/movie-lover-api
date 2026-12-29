import { MediaType } from 'src/entities';

export interface MediaCardDto {
  tmdbId: number;
  type: MediaType;
  reason?: string;
  inLibrary: boolean;
}
