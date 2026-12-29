import { ModelOption } from './model-fallback';
import { ModelQuotaTracker } from './model-quota-tracker';

/** Points at the Flash model to try first and moves past models that fail, wrapping around. */
export class FlashRotation<M> {
  private index = 0;

  constructor(private readonly models: ModelOption<M>[]) {}

  /** Returns the current model, or the next one after it whose daily quota is not exhausted. */
  pick(quota: ModelQuotaTracker): ModelOption<M> | undefined {
    for (let offset = 0; offset < this.models.length; offset++) {
      const option = this.models[(this.index + offset) % this.models.length];
      if (!quota.isBlocked(option.name)) {
        return option;
      }
    }
    return undefined;
  }

  /** Makes the model after `name` the current one. */
  advancePast(name: string): void {
    const position = this.models.findIndex((option) => option.name === name);
    if (position !== -1) {
      this.index = (position + 1) % this.models.length;
    }
  }
}
