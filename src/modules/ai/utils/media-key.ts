import { MediaType } from 'src/entities';

export const toMediaKey = (type: MediaType, tmdbId: number): string =>
  `${type}:${tmdbId}`;
