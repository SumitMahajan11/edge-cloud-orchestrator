import type { PrismaClient, Task } from '@prisma/client';
import axios from 'axios';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WebSocketManager } from '../websocket-manager';
import { TaskScheduler } from '../task-scheduler';

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
    isAxiosError: vi.fn().mockReturnValue(false),
  },
}));

vi.mock('@edgecloud/shared-kernel', () => ({
  SCHEDULER_CONSTANTS: {
    TASK_TIMEOUT_MS: 300000,
    REDIS_KEY_TTL_SEC: 3600,
    REQUEST_TIMEOUT_MS: 30000,
    CIRCUIT_BREAKER_THRESHOLD: 5,
    CIRCUIT_BREAKER_RESET_MS: 60000,
    LEADER_LOCK_TTL_MS: 10000,
    LEADER_LOCK_KEY: 'leader:lock',
  },
  LeaderElection: vi.fn().mockImplementation(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    isCurrentlyLeader: vi.fn().mockReturnValue(true),
  })),
  tracer: {
    startActiveSpan: vi
      .fn()
      .mockImplementation(
        (
          _name: string,
          _opts: unknown,
          cb?: (span: {
            end: () => void;
            setStatus: () => void;
            recordException: () => void;
            setAttribute: () => void;
          }) => unknown,
        ) =>
          (typeof _opts === 'function' ? _opts : cb)!({
            end: vi.fn(),
            setStatus: vi.fn(),
            recordException: vi.fn(),
            setAttribute: vi.fn(),
          }),
      ),
  },
  getRequestId: vi.fn().mockReturnValue('req-1'),
  getTraceId: vi.fn().mockReturnValue('trace-1'),
  createLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
  SpanStatusCode: { OK: 0, ERROR: 1 },
  SpanKind: { INTERNAL: 0, SERVER: 1, CLIENT: 2, PRODUCER: 3, CONSUMER: 4 },
}));

vi.mock('@edgecloud/ml-scheduler', () => ({
  SchedulingPredictor: vi.fn(),
  MLScheduler: vi.fn().mockImplementation(() => ({ checkHotSwap: vi.fn() })),
  ModelRegistry: vi.fn(),
  DriftDetector: vi.fn().mockImplementation(() => ({ onDrift: vi.fn() })),
  FeatureExtractor: vi.fn(),
  OutcomeCollector: vi.fn(),
  IncrementalUpdater: vi.fn(),
  GridCarbonClient: vi.fn(),
}));

vi.mock('@edgecloud/observability', () => ({
  MetricsCollector: vi.fn().mockImplementation(() => ({
    recordTaskCreated: vi.fn(),
  })),
}));

vi.mock('../../config/env', () => ({
  env: {
    FORCE_MOCK_DB: false,
    REQUEST_SIGNATURE_SECRET: 's'.repeat(32),
  },
}));

interface SchedulerInternals {
  assignTask: (
    task: Task,
    node: { id: string; url: string },
  ) => Promise<void>;
  schedulerRateLimiter: {
    recordTaskCompleted: ReturnType<typeof vi.fn>;
  };
  circuitBreakerRegistry: {
    getOrCreate: ReturnType<typeof vi.fn>;
  };
}

interface MockPrisma {
  edgeNode: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  task: {
    update: ReturnType<typeof vi.fn>;
  };
  taskExecution: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  auditLog: {
    create: ReturnType<typeof vi.fn>;
  };
  schedulingDecision: {
    upsert: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn<[unknown], Promise<unknown>>>;
}

describe('TaskScheduler /run-task response handling', () => {
  let scheduler: TaskScheduler;
  let schedulerInternals: SchedulerInternals;
  let mockPrisma: MockPrisma;
  let mockRedis: { del: ReturnType<typeof vi.fn> };
  let mockWsManager: { broadcast: ReturnType<typeof vi.fn> };
  let mockLogger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    debug: ReturnType<typeof vi.fn>;
  };
  let mockRateLimiter: { recordTaskCompleted: ReturnType<typeof vi.fn> };

  const task = {
    id: 'task-1',
    name: 'alpine-test',
    type: 'CUSTOM',
    input: {},
    runtime: 'DOCKER',
    affinity: null,
    image: 'alpine:3.19',
    tenantId: 'tenant-1',
    policy: 'round-robin',
    metadata: {},
  } as unknown as Task;

  const node = { id: 'node-1', url: 'http://127.0.0.1:4001' };

  beforeEach(() => {
    vi.clearAllMocks();

    mockPrisma = {
      edgeNode: {
        findUnique: vi.fn().mockResolvedValue({
          tasksRunning: 0,
          maxTasks: 10,
          status: 'ONLINE',
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      task: {
        update: vi.fn().mockResolvedValue({}),
      },
      taskExecution: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'exec-1' }),
        update: vi.fn().mockResolvedValue({ id: 'exec-1' }),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({}),
      },
      schedulingDecision: {
        upsert: vi.fn().mockResolvedValue({}),
      },
      $transaction: vi.fn(async (arg: unknown) => {
        if (typeof arg === 'function') {
          return (arg as (tx: MockPrisma) => Promise<unknown>)(mockPrisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      }),
    };

    mockRedis = {
      del: vi.fn().mockResolvedValue(1),
    };

    mockWsManager = {
      broadcast: vi.fn(),
    };

    mockLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    };

    mockRateLimiter = {
      recordTaskCompleted: vi.fn().mockResolvedValue(undefined),
    };

    scheduler = new TaskScheduler(
      mockPrisma as unknown as PrismaClient,
      mockRedis as unknown as Redis,
      mockWsManager as unknown as WebSocketManager,
      mockLogger as unknown as Logger,
    );
    schedulerInternals = scheduler as unknown as SchedulerInternals;
    schedulerInternals.schedulerRateLimiter = mockRateLimiter;
    schedulerInternals.circuitBreakerRegistry = {
      getOrCreate: vi.fn().mockReturnValue({
        execute: vi.fn((fn: () => Promise<unknown>) => fn()),
      }),
    };
  });

  it('marks task and execution COMPLETED and decrements tasksRunning once on status "completed"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-1',
        status: 'completed',
        exitCode: 0,
        stdout: 'hello\n',
        stderr: '',
        executionTime: 123,
      },
    });

    await schedulerInternals.assignTask(task, node);

    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: 'task-1' },
      data: { status: 'COMPLETED' },
    });
    expect(mockPrisma.taskExecution.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'exec-1' },
        data: expect.objectContaining({
          status: 'COMPLETED',
          exitCode: 0,
          durationMs: 123,
          output: { stdout: 'hello\n', stderr: '' },
        }),
      }),
    );
    const decrements = mockPrisma.edgeNode.update.mock.calls.filter(
      (c: Array<{ data?: { tasksRunning?: { decrement?: number } } }>) =>
        c[0]?.data?.tasksRunning?.decrement === 1,
    );
    expect(decrements).toHaveLength(1);
    expect(mockRateLimiter.recordTaskCompleted).toHaveBeenCalledTimes(1);
    expect(mockRateLimiter.recordTaskCompleted).toHaveBeenCalledWith('node-1');
  });

  it('marks task and execution FAILED with error text and decrements tasksRunning once on status "failed"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-1',
        status: 'failed',
        error: 'pull access denied for nonexistent:1.0',
        executionTime: 45,
      },
    });

    await schedulerInternals.assignTask(task, node);

    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: 'task-1' },
      data: {
        status: 'FAILED',
        reason: 'pull access denied for nonexistent:1.0',
      },
    });
    expect(mockPrisma.taskExecution.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'exec-1' },
        data: expect.objectContaining({
          status: 'FAILED',
          error: 'pull access denied for nonexistent:1.0',
          durationMs: 45,
        }),
      }),
    );
    const decrements = mockPrisma.edgeNode.update.mock.calls.filter(
      (c: Array<{ data?: { tasksRunning?: { decrement?: number } } }>) =>
        c[0]?.data?.tasksRunning?.decrement === 1,
    );
    expect(decrements).toHaveLength(1);
    expect(mockRateLimiter.recordTaskCompleted).toHaveBeenCalledTimes(1);
  });

  it('marks task and execution FAILED with error text and decrements tasksRunning once on status "timeout"', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({
      data: {
        taskId: 'task-1',
        status: 'timeout',
        exitCode: 137,
        error: 'Task exceeded max duration: 5s',
        executionTime: 5002,
      },
    });

    await schedulerInternals.assignTask(task, node);

    expect(mockPrisma.task.update).toHaveBeenCalledWith({
      where: { id: 'task-1' },
      data: {
        status: 'FAILED',
        reason: 'Task exceeded max duration: 5s',
      },
    });
    expect(mockPrisma.taskExecution.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'exec-1' },
        data: expect.objectContaining({
          status: 'FAILED',
          exitCode: 137,
          error: 'Task exceeded max duration: 5s',
          durationMs: 5002,
        }),
      }),
    );
    const decrements = mockPrisma.edgeNode.update.mock.calls.filter(
      (c: Array<{ data?: { tasksRunning?: { decrement?: number } } }>) =>
        c[0]?.data?.tasksRunning?.decrement === 1,
    );
    expect(decrements).toHaveLength(1);
    expect(mockRateLimiter.recordTaskCompleted).toHaveBeenCalledTimes(1);
  });
});
