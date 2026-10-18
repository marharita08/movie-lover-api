import * as z from 'zod';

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
});

export type RouterDecisionDto = z.infer<typeof routerDecisionSchema>;
