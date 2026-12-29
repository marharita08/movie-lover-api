import { UserPreference } from 'src/entities';

export interface PreferenceRef {
  ref: string;
  text: string;
}

/** Maps short per-turn references such as `p1` to the user's saved preferences. */
export class PreferenceRefs {
  private readonly preferences = new Map<string, UserPreference>();
  private nextIndex = 1;

  constructor(preferences: UserPreference[]) {
    preferences.forEach((preference) => this.register(preference));
  }

  get entries(): PreferenceRef[] {
    return [...this.preferences].map(([ref, preference]) => ({
      ref,
      text: preference.text,
    }));
  }

  register(preference: UserPreference): string {
    const ref = `p${this.nextIndex++}`;
    this.preferences.set(ref, preference);
    return ref;
  }

  resolve(ref: string): string | undefined {
    return this.preferences.get(this.toKey(ref))?.id;
  }

  remove(ref: string): void {
    this.preferences.delete(this.toKey(ref));
  }

  private toKey(ref: string): string {
    return ref
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '');
  }
}
