import { describe, expect, it, vi } from 'vitest';
import { TaskScheduler } from '../task-scheduler';

function makeScheduler(overrides: Record<string, unknown>) {
  const scheduler = Object.create(TaskScheduler.prototype) as Record<string, unknown>;
  Object.assign(scheduler, {
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    wsManager: { broadcast: vi.fn() },
    driftDetector: { reset: vi.fn() },
    mlScheduler: { checkHotSwap: vi.fn().mockResolvedValue(undefined) },
    retrainStatus: 'IDLE',
    retrainError: null,
    ...overrides,
  });
  return scheduler as unknown as TaskScheduler;
}

describe('TaskScheduler unevaluated model (mae: null) promotion guards', () => {
  it('never promotes an unevaluated shadow model even when shadowMAE <= 0.35', async () => {
    const promoteModel = vi.fn().mockResolvedValue(undefined);
    const redisDel = vi.fn().mockResolvedValue(1);
    const prevLimit = process.env.SHADOW_EVAL_LIMIT;
    process.env.SHADOW_EVAL_LIMIT = '1';

    try {
      const scheduler = makeScheduler({
        redis: {
          rpush: vi.fn().mockResolvedValue(1),
          incr: vi.fn().mockResolvedValue(1),
          lrange: vi.fn().mockResolvedValue(['0.05']),
          del: redisDel,
        },
        modelRegistry: {
          getModelMetadata: vi.fn().mockResolvedValue({
            version: 'shadow-null-mae',
            mae: null,
            mae_status: 'not evaluated',
          }),
          getActiveModel: vi.fn().mockResolvedValue({
            version: 'active-v1',
            mae: 0.2,
          }),
          promoteModel,
        },
      });

      await (
        scheduler as unknown as {
          processShadowOutcome: (
            metadata: Record<string, unknown>,
            actualScore: number,
          ) => Promise<void>;
        }
      ).processShadowOutcome(
        { shadowResult: { version: 'shadow-null-mae', score: 0.9 } },
        0.85,
      );

      expect(promoteModel).not.toHaveBeenCalled();
      expect(redisDel).toHaveBeenCalledWith('ml:shadow_model_version');
      expect((scheduler as unknown as { retrainStatus: string }).retrainStatus).toBe('FAILED');
      expect((scheduler as unknown as { retrainError: string }).retrainError).toContain(
        'MAE is null',
      );
    } finally {
      if (prevLimit === undefined) {
        delete process.env.SHADOW_EVAL_LIMIT;
      } else {
        process.env.SHADOW_EVAL_LIMIT = prevLimit;
      }
    }
  });

  it('rejects an unevaluated candidate (mae: null) before entering Shadow Mode', async () => {
    const redisSet = vi.fn().mockResolvedValue('OK');
    const promoteModel = vi.fn().mockResolvedValue(undefined);
    const runUpdate = vi.fn().mockResolvedValue('cand-null-mae');

    const scheduler = makeScheduler({
      redis: {
        set: redisSet,
        del: vi.fn().mockResolvedValue(1),
      },
      mlScheduler: {
        checkHotSwap: vi.fn().mockResolvedValue(undefined),
      },
      outcomeCollector: {
        getStats: vi.fn().mockResolvedValue({ count: 100 }),
      },
      incrementalUpdater: {
        runUpdate,
      },
      featureExtractor: {
        extractTrainingData: vi.fn().mockResolvedValue(
          new Array(60).fill({ features: [], label: 1 }),
        ),
      },
      modelRegistry: {
        getModelMetadata: vi.fn().mockResolvedValue({
          version: 'cand-null-mae',
          mae: null,
          mae_status: 'not evaluated',
        }),
        getActiveModel: vi.fn().mockResolvedValue({
          version: 'active-v1',
          mae: 0.2,
        }),
        promoteModel,
      },
    });

    await scheduler.triggerMLRetrain();

    // Allow async background pipeline microtasks to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(runUpdate).toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalledWith('ml:shadow_model_version', 'cand-null-mae');
    expect(promoteModel).not.toHaveBeenCalled();
    expect((scheduler as unknown as { retrainStatus: string }).retrainStatus).toBe('FAILED');
    expect((scheduler as unknown as { retrainError: string }).retrainError).toContain(
      'unevaluated (mae is null)',
    );
  });
});
