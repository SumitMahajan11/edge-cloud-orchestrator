import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { pino } from 'pino';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { SYSTEM_INVARIANTS, SAFE_FIXES } from '@edgecloud/shared-kernel';
import { ConsistencyCheckerJob } from '../consistency-checker';
import * as metrics from '../../services/metrics-service';

// Mock metrics
vi.mock('../../services/metrics-service', () => ({
  consistencyViolationsTotal: { labels: vi.fn(() => ({ inc: vi.fn() })) },
  consistencyAutoFixesTotal: { labels: vi.fn(() => ({ inc: vi.fn() })) },
}));

// Mock AWS S3
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn(() => ({ send: vi.fn() })),
  PutObjectCommand: vi.fn(),
}));

describe('ConsistencyCheckerJob', () => {
  let prisma: any;
  let logger: any;
  let job: ConsistencyCheckerJob;

  beforeEach(() => {
    prisma = {
      $queryRawUnsafe: vi.fn(),
      auditLog: { create: vi.fn() },
      task: { updateMany: vi.fn() },
      edgeNode: { updateMany: vi.fn() },
      $transaction: vi.fn((cb) => (typeof cb === 'function' ? cb(prisma) : cb)),
    };
    logger = pino({ level: 'silent' });
    job = new ConsistencyCheckerJob(prisma as any, logger, 3);

    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('should detect invariant violations and report them', async () => {
    // Mock violations for Invariant 1 (TASK_EXECUTION_SYNC)
    prisma.$queryRawUnsafe.mockImplementation((query: string) => {
      if (
        query.includes('tasks t') &&
        query.includes('HAVING COUNT(te.id) != 1')
      ) {
        return Promise.resolve([
          { id: 'task-1', name: 'Broken Task', running_executions: 0 },
        ]);
      }
      return Promise.resolve([]);
    });

    await job.run();

    // Verify detection
    expect(prisma.$queryRawUnsafe).toHaveBeenCalled();
    expect(metrics.consistencyViolationsTotal.labels).toHaveBeenCalledWith(
      'TASK_EXECUTION_SYNC',
    );

    // Verify audit log creation
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'CONSISTENCY_VIOLATION',
          tenantId: 'SYSTEM',
        }),
      }),
    );
  });

  it('should treat STUCK_SCHEDULING as report-only and not modify tasks', async () => {
    // Mock stuck tasks for STUCK_SCHEDULING check
    prisma.$queryRawUnsafe.mockImplementation((query: string) => {
      if (
        query.includes("status = 'SCHEDULED'") &&
        query.includes("INTERVAL '10 minutes'")
      ) {
        return Promise.resolve([{ id: 'task-stuck' }]);
      }
      return Promise.resolve([]);
    });

    await job.run();

    // Verify no mutation was applied
    expect(prisma.task.updateMany).not.toHaveBeenCalled();
    expect(metrics.consistencyAutoFixesTotal.labels).not.toHaveBeenCalledWith(
      'STUCK_SCHEDULING',
      'success',
    );

    const putCalls = vi.mocked(PutObjectCommand).mock.calls;
    const lastPutInput = putCalls[putCalls.length - 1]?.[0];
    if (typeof lastPutInput?.Body !== 'string') {
      throw new Error('Expected consistency report body to be a JSON string');
    }
    const report = JSON.parse(lastPutInput.Body) as {
      autoFixes: Array<{
        name: string;
        status?: string;
        reportedCount?: number;
        fixedCount?: number;
        ids?: string[];
      }>;
      summary: {
        fixedCount: number;
      };
    };

    expect(report.autoFixes).toContainEqual({
      name: 'STUCK_SCHEDULING',
      status: 'REPORT_ONLY',
      reportedCount: 1,
      fixedCount: 0,
      ids: ['task-stuck'],
    });
    expect(report.summary.fixedCount).toBe(0);
  });

  it('should handle offline nodes and reassign tasks', async () => {
    // Mock ghost node
    prisma.$queryRawUnsafe.mockImplementation((query: string) => {
      if (
        query.includes("status = 'ONLINE'") &&
        query.includes("INTERVAL '5 minutes'")
      ) {
        return Promise.resolve([{ id: 'node-dead' }]);
      }
      return Promise.resolve([]);
    });

    await job.run();

    // Verify node marked as OFFLINE
    expect(prisma.edgeNode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['node-dead'] } },
        data: { status: 'OFFLINE' },
      }),
    );

    // Verify tasks reassigned
    expect(prisma.task.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          nodeId: { in: ['node-dead'] },
          status: 'RUNNING',
        },
        data: expect.objectContaining({ status: 'PENDING' }),
      }),
    );
  });

  it('should schedule the job to run at the correct hour', async () => {
    const runSpy = vi.spyOn(job, 'run').mockResolvedValue();

    // Set time to 3:00 AM
    vi.setSystemTime(new Date('2024-01-01T03:00:00Z'));

    job.start();

    // Advance timers by more than 1 minute to ensure it ticks
    await vi.advanceTimersByTimeAsync(120000);

    expect(runSpy).toHaveBeenCalled();
  });

  it('should report failed invariant and auto-fix queries as "check failed" instead of 0 violations', async () => {
    prisma.$queryRawUnsafe.mockImplementation((query: string) => {
      if (query.includes('webhook_deliveries')) {
        return Promise.reject(
          new Error('invalid input value for enum "WebhookDeliveryStatus"'),
        );
      }
      if (
        query.includes("status = 'SCHEDULED'") &&
        query.includes("INTERVAL '10 minutes'")
      ) {
        return Promise.reject(new Error('column "updatedAt" does not exist'));
      }
      return Promise.resolve([]);
    });

    await job.run();

    const putCalls = vi.mocked(PutObjectCommand).mock.calls;
    expect(putCalls.length).toBeGreaterThan(0);
    const lastPutInput = putCalls[putCalls.length - 1]?.[0];
    if (typeof lastPutInput?.Body !== 'string') {
      throw new Error('Expected consistency report body to be a JSON string');
    }
    const report = JSON.parse(lastPutInput.Body) as {
      invariants: Array<{
        name: string;
        status?: string;
        violated: boolean | null;
        violationCount: number | null;
        error?: string;
      }>;
      autoFixes: Array<{
        name: string;
        status?: string;
        error?: string;
      }>;
      summary: {
        failedChecks: number;
        totalViolations: number;
      };
    };

    const webhookResult = report.invariants.find(
      (inv) => inv.name === 'WEBHOOK_TASK_REFERENCE',
    );
    expect(webhookResult).toEqual(
      expect.objectContaining({
        name: 'WEBHOOK_TASK_REFERENCE',
        status: 'check failed',
        violated: null,
        violationCount: null,
      }),
    );
    expect(webhookResult?.error).toContain('WebhookDeliveryStatus');

    const stuckFixResult = report.autoFixes.find(
      (fix) => fix.name === 'STUCK_SCHEDULING',
    );
    expect(stuckFixResult).toEqual(
      expect.objectContaining({
        name: 'STUCK_SCHEDULING',
        status: 'check failed',
      }),
    );
    expect(stuckFixResult?.error).toContain('updatedAt');

    expect(report.summary.failedChecks).toBe(2);
    expect(report.summary.totalViolations).toBe(0);
  });

  it('should use valid schema enum and column names in invariant and safe-fix queries', () => {
    expect(SYSTEM_INVARIANTS.WEBHOOK_TASK_REFERENCE.query).toContain(
      "status = 'DELIVERED'",
    );
    expect(SYSTEM_INVARIANTS.WEBHOOK_TASK_REFERENCE.query).not.toContain(
      "status = 'COMPLETED'",
    );

    expect(SAFE_FIXES.STUCK_SCHEDULING.reportOnly).toBe(true);
    expect(SAFE_FIXES.STUCK_SCHEDULING.query).toContain('"submittedAt"');
    expect(SAFE_FIXES.STUCK_SCHEDULING.query).not.toContain('"updatedAt"');
  });
});
