import * as z from 'zod';

import { LibraryTheme } from '../../list/dto';
import { ChatIntent } from '../const/const';

export const routerDecisionSchema = z.object({
  intent: z.enum([
    ChatIntent.CHAT,
    ChatIntent.LIBRARY_QUERY,
    ChatIntent.RECOMMEND,
  ]),
  includeLibraryTitles: z.boolean(),
  requestedCount: z.number().int().positive().nullable(),
  wantsAll: z.boolean(),
  theme: z.object({
    keywords: z.array(z.string()),
    genres: z.array(z.string()),
    country: z.string(),
  }),
});

export type RouterOutputDto = z.infer<typeof routerDecisionSchema>;

export type RouterDecisionDto = Omit<RouterOutputDto, 'theme'> & {
  theme: LibraryTheme | null;
};
