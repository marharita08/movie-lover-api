import { NotFoundException } from '@nestjs/common';

import { UserPreference } from 'src/entities';

import {
  PreferenceSaveStatus,
  UserPreferenceService,
} from '../../user-preference/user-preference.service';

import { PreferenceAgentToolsService } from './preference-agent-tools.service';
import { PreferenceRefs } from './preference-refs';

describe('PreferenceAgentToolsService', () => {
  let userPreferenceService: { add: jest.Mock; delete: jest.Mock };
  let refs: PreferenceRefs;
  let tools: ReturnType<PreferenceAgentToolsService['createTools']>;

  const userId = 'user-1';

  const invoke = async (name: string, args: Record<string, unknown>) => {
    const target = tools.find((tool) => tool.name === name)! as unknown as {
      invoke: (input: Record<string, unknown>) => Promise<string>;
    };
    return JSON.parse(await target.invoke(args)) as Record<string, unknown>;
  };

  beforeEach(() => {
    userPreferenceService = { add: jest.fn(), delete: jest.fn() };
    refs = new PreferenceRefs([
      { id: 'uuid-1', text: "Doesn't like horror" },
    ] as UserPreference[]);
    tools = new PreferenceAgentToolsService(
      userPreferenceService as unknown as UserPreferenceService,
    ).createTools(userId, refs);
  });

  it('should save a fact and return its new short id', async () => {
    userPreferenceService.add.mockResolvedValue({
      status: PreferenceSaveStatus.SAVED,
      preference: { id: 'uuid-2', text: 'Likes horror' },
    });

    const result = await invoke('remember_preference', {
      fact: 'Likes horror',
    });

    expect(userPreferenceService.add).toHaveBeenCalledWith(
      userId,
      'Likes horror',
    );
    expect(result).toEqual({ status: PreferenceSaveStatus.SAVED, id: 'p2' });
    expect(refs.resolve('p2')).toBe('uuid-2');
  });

  it('should return the status without an id when nothing was saved', async () => {
    userPreferenceService.add.mockResolvedValue({
      status: PreferenceSaveStatus.DUPLICATE,
    });

    const result = await invoke('remember_preference', {
      fact: "Doesn't like horror",
    });

    expect(result).toEqual({ status: PreferenceSaveStatus.DUPLICATE });
  });

  it('should delete a preference by its short id', async () => {
    const result = await invoke('forget_preference', { id: '[P1]' });

    expect(userPreferenceService.delete).toHaveBeenCalledWith('uuid-1', userId);
    expect(result).toEqual({ status: 'deleted' });
    expect(refs.resolve('p1')).toBeUndefined();
  });

  it('should not delete anything for an unknown short id', async () => {
    const result = await invoke('forget_preference', { id: 'p7' });

    expect(userPreferenceService.delete).not.toHaveBeenCalled();
    expect(result).toEqual({ status: 'not_found' });
  });

  it('should report a preference deleted elsewhere as not found', async () => {
    userPreferenceService.delete.mockRejectedValue(new NotFoundException());

    const result = await invoke('forget_preference', { id: 'p1' });

    expect(result).toEqual({ error: 'Not found' });
  });

  it('should keep short ids unique after a deletion', async () => {
    refs.remove('p1');

    expect(
      refs.register({ id: 'uuid-3', text: 'Likes anime' } as UserPreference),
    ).toBe('p2');
    expect(refs.entries).toEqual([{ ref: 'p2', text: 'Likes anime' }]);
  });
});
