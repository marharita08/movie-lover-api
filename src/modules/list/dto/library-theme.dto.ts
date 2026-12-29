import { MediaType } from 'src/entities';

export interface LibraryTheme {
  keywords: string[];
  genres: string[];
  country: string | null;
}

export interface ThemeTitle {
  tmdbId: number | null;
  title: string;
  type: MediaType;
  year: number | null;
  genres: string[];
  keywords: string[];
  userRating: number | null;
}
