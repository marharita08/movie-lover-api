import { Injectable } from '@nestjs/common';
import { tool } from 'langchain';
import * as z from 'zod';

import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { MAX_PREFERENCE_LENGTH } from '../../user-preference/const/user-preference-limits';
import { UserPreferenceService } from '../../user-preference/user-preference.service';

import { PreferenceRefs } from './preference-refs';
import { toToolResult } from './tool-result';

@Injectable()
@TraceCalls()
export class PreferenceAgentToolsService {
  constructor(private readonly userPreferenceService: UserPreferenceService) {}

  createTools(userId: string, refs: PreferenceRefs) {
    const rememberPreference = tool(
      ({ fact }) =>
        toToolResult('remember_preference', async () => {
          const { status, preference } = await this.userPreferenceService.add(
            userId,
            fact,
          );
          return preference
            ? { status, id: refs.register(preference) }
            : { status };
        }),
      {
        name: 'remember_preference',
        description:
          'Saves a short lasting fact the user stated about their taste or viewing situation, written in English (e.g. "Doesn\'t like horror", "Watches with kids").',
        schema: z.object({
          fact: z.string().trim().min(1).max(MAX_PREFERENCE_LENGTH),
        }),
      },
    );

    const forgetPreference = tool(
      ({ id }) =>
        toToolResult('forget_preference', async () => {
          const preferenceId = refs.resolve(id);
          if (!preferenceId) {
            return { status: 'not_found' };
          }
          await this.userPreferenceService.delete(preferenceId, userId);
          refs.remove(id);
          return { status: 'deleted' };
        }),
      {
        name: 'forget_preference',
        description:
          'Deletes a saved preference by its id (e.g. "p1") from the saved preferences section.',
        schema: z.object({
          id: z.string().trim().min(1).max(10),
        }),
      },
    );

    return [rememberPreference, forgetPreference];
  }
}
