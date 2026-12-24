import type { PrismaClient } from '@prisma/client';
import axios from 'axios';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createTaskLifecycleSaga,
  type TaskSagaContext,
} from '../task-lifecycle-saga';

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
    isAxiosError: vi.fn().mockReturnValue(false),
  },
}));

vi.mock('../../utils/circuit-breakers', () => ({
  withCircuitBreaker: vi.fn((_opts: unknown, fn: () => Promise<unknown>) => fn()),
  circuitBreakerConfigs: { nodeAgent: {} },
}));

vi.mock('../../config/env', () => ({
  env: {
    REQUEST_SIGNATURE_SECRET: 's'.repeat(32),
  },
}));

describe('task-lifecycle-saga SendAssignmentToAgent', () => {
  const mockPrisma = {
    task: {
      findUnique: vi.fn().mockResolvedValue({ image: 'alpine:3.19' }),
      update: vi.fn().mockResolvedValue({}),
    },
    taskExecution: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  } as unknown as PrismaClient;

  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;

  const mockIdempotency = {
    checkAndRecord: vi.fn().mockResolvedValue({ isDuplicate: false }),
    complete: vi.fn().mockResolvedValue(undefined),
  };

  const baseContext: TaskSagaContext = {
    taskId: 'task-saga-1',
    taskName: 'saga-test',
    taskType: 'CUSTOM',
    priority: 'HIGH',
    nodeId: 'node-1',
    nodeUrl: 'http://127.0.0.1:4001',
    input: {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (
      mockPrisma.task.findUnique as ReturnType<typeof vi.fn>
    ).mockResolvedValue({ image: 'alpine:3.19' });
  });

  function getSendStep() {
    const saga = createTaskLifecycleSaga(
      mockPrisma,
      mockLogger,
      mockIdempotency,
      {},
    );
    const step = saga.steps.find((s) => s.name === 'SendAssignmentToAgent');
    if (!step) {
      throw new Error('SendAssignmentToAgent step not found');
    }
    return step;
  }

  it('throws when agent returns status "failed"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-saga-1',
        status: 'failed',
        error: 'image pull failed',
      },
    });

    await expect(getSendStep().execute(baseContext, {} as never)).rejects.toThrow(
      'Task dispatch failed: image pull failed',
    );
  });

  it('throws when agent returns status "timeout"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-saga-1',
        status: 'timeout',
        error: 'Task exceeded max duration: 5s',
      },
    });

    await expect(getSendStep().execute(baseContext, {} as never)).rejects.toThrow(
      'Task dispatch failed: Task exceeded max duration: 5s',
    );
  });

  it('returns output when agent returns status "completed"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-saga-1',
        status: 'completed',
        containerId: 'ctr-123',
        stdout: 'ok\n',
      },
    });

    const res = await getSendStep().execute(baseContext, {} as never);
    expect(res).toEqual(
      expect.objectContaining({
        containerId: 'ctr-123',
      }),
    );
  });
});
