import { MediaType } from 'src/entities';

import { toMediaKey } from '../utils/media-key';

/** Collects the `type:tmdbId` pairs returned by tool calls during one agent run. */
export class SeenMediaTracker {
  private readonly keys = new Set<string>();

  add(type: MediaType, tmdbId: number | null | undefined): void {
    if (tmdbId) {
      this.keys.add(toMediaKey(type, tmdbId));
    }
  }

  has(type: MediaType, tmdbId: number): boolean {
    return this.keys.has(toMediaKey(type, tmdbId));
  }
}
