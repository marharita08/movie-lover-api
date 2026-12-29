import { FlashRotation } from './flash-rotation';
import { ModelQuotaTracker } from './model-quota-tracker';

const MODELS = ['a', 'b', 'c'].map((name) => ({ name, model: name }));

describe('FlashRotation', () => {
  let quota: ModelQuotaTracker;
  let rotation: FlashRotation<string>;

  beforeEach(() => {
    quota = new ModelQuotaTracker();
    rotation = new FlashRotation(MODELS);
  });

  it('starts with the first model', () => {
    expect(rotation.pick(quota)?.name).toBe('a');
  });

  it('moves past a model and wraps around after the last one', () => {
    rotation.advancePast('a');
    expect(rotation.pick(quota)?.name).toBe('b');

    rotation.advancePast('c');
    expect(rotation.pick(quota)?.name).toBe('a');
  });

  it('skips models out of daily quota without moving the pointer', () => {
    quota.block('a', 60_000);

    expect(rotation.pick(quota)?.name).toBe('b');

    jest.useFakeTimers({ now: Date.now() + 60_001 });
    try {
      expect(rotation.pick(quota)?.name).toBe('a');
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns nothing when every model is out of daily quota', () => {
    MODELS.forEach(({ name }) => quota.block(name, 60_000));

    expect(rotation.pick(quota)).toBeUndefined();
  });
});
