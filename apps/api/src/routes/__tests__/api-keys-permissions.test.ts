import fastify from 'fastify';
import { Permissions, RolePermissions } from '@edgecloud/shared-kernel';
import { generateTestToken } from '../../__tests__/helpers/token-factory.js';

vi.hoisted(() => {
  process.env.LOG_LEVEL = 'fatal';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'a'.repeat(32);
  process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
  process.env.ENCRYPTION_KEY = 'a'.repeat(32);
});

const { JWT_SECRET } = vi.hoisted(() => ({
  JWT_SECRET: 'a'.repeat(32),
}));

// Mock logger
vi.mock('../../lib/logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    child: vi.fn().mockReturnThis(),
  },
  createLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
  logRequest: vi.fn(),
  logError: vi.fn(),
  logAudit: vi.fn(),
  logPerformance: vi.fn(),
}));

vi.mock('../../config/env', () => ({
  env: {
    JWT_SECRET,
    NODE_ENV: 'test',
    LOG_LEVEL: 'fatal',
    LOG_FORMAT: 'json',
    JWT_ISSUER: 'edge-cloud-orchestrator',
    JWT_AUDIENCE: 'edge-cloud-clients',
    DATABASE_URL: 'postgresql://localhost:5432/test',
    ENCRYPTION_KEY: 'a'.repeat(32),
    KAFKA_BROKERS: 'localhost:9092',
  },
}));

// Mock mtls-authentication
vi.mock('../../services/mtls-authentication.js', () => ({
  CertificateAuthorityManager: vi.fn().mockImplementation(() => ({
    initialize: vi.fn().mockResolvedValue({ certificatePem: 'mock' }),
    getCACertificate: vi.fn().mockReturnValue('mock-ca-cert'),
  })),
  AgentRegistrationService: vi.fn().mockImplementation(() => ({
    registerAgent: vi.fn(),
  })),
}));

// Mock event-bus
vi.mock('@edgecloud/event-bus', () => ({
  EventBus: vi.fn().mockImplementation(() => ({
    connect: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
  })),
}));

import { v2Routes } from '../v2-manifest.js';

describe('API Key Permissions Security Suite', () => {
  let app: any;
  const tenantId = '00000000-0000-0000-0000-000000000002';
  const mockUserId = '00000000-0000-0000-0000-000000000001';

  const mockApiKeyService = {
    createApiKey: vi.fn().mockImplementation((_, name, permissions) => {
      return Promise.resolve({
        id: 'key-123',
        name,
        key: 'edge_test_raw_key_value',
        permissions,
      });
    }),
    validateApiKey: vi.fn(),
    revokeApiKey: vi.fn(),
  };

  const mockPrisma: any = {
    apiKey: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'key-1' }),
      update: vi.fn().mockResolvedValue({ id: 'key-1' }),
      delete: vi.fn().mockResolvedValue({ id: 'key-1' }),
    },
    auditLog: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    $disconnect: vi.fn().mockResolvedValue(undefined),
    $transaction: vi.fn(async (cb) =>
      typeof cb === 'function' ? cb(mockPrisma) : cb,
    ),
    isMock: true,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    app = fastify({ logger: false });

    app.decorate('prisma', mockPrisma);
    app.decorateRequest('tPrisma', {
      getter: function (this: any) {
        return mockPrisma;
      },
    });

    app.decorate('dbCircuitBreaker', { execute: vi.fn((cb: any) => cb()) });
    app.decorate('redis', {
      get: vi.fn(),
      set: vi.fn(),
      ping: vi.fn().mockResolvedValue('PONG'),
    });
    app.decorate('taskScheduler', {
      enqueue: vi.fn(),
      recordTaskSubmission: vi.fn(),
      triggerMLRetrain: vi.fn().mockResolvedValue({ success: true }),
      getMLDriftState: vi.fn().mockResolvedValue({ driftScore: 0 }),
      featureExtractor: {
        extractTrainingData: vi.fn().mockResolvedValue([]),
      },
      modelRegistry: { promoteModel: vi.fn() },
    });
    app.decorate('wsManager', {
      broadcast: vi.fn(),
      broadcastToTenant: vi.fn(),
    });
    app.decorate('rateLimitService', {
      checkLimit: vi.fn().mockResolvedValue({ allowed: true }),
    });
    app.decorate('backpressureController', {
      isOverloaded: vi.fn().mockReturnValue(false),
    });
    app.decorate('gracefulDegradation', {
      isDegraded: vi.fn().mockReturnValue(false),
    });
    app.decorate('apiKeyService', mockApiKeyService);

    const { authenticate, requirePermission, requireRole } =
      await import('../../middleware/auth.middleware.js');
    app.decorate('authenticate', authenticate);
    app.decorate('requirePermission', requirePermission);
    app.decorate('requireRole', requireRole);

    const { ErrorSchema, HealthSchema } =
      await import('@edgecloud/shared-kernel');
    const { zodToFastifySchema } = await import('../../utils/zod-schema.js');
    app.addSchema({ $id: 'ErrorSchema', ...zodToFastifySchema(ErrorSchema) });
    app.addSchema({ $id: 'HealthSchema', ...zodToFastifySchema(HealthSchema) });

    await app.register(v2Routes, { prefix: '/v2' });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('VIEWER requesting ["*"] gets 400 or 403', async () => {
    const token = generateTestToken({
      id: mockUserId,
      email: 'viewer@example.com',
      role: 'VIEWER',
      tenantId,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/v2/api-keys',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        name: 'test-star-key',
        permissions: ['*'],
      },
    });

    expect([400, 403]).toContain(response.statusCode);
  });

  it('VIEWER requesting a permission outside the viewer role gets 403', async () => {
    const token = generateTestToken({
      id: mockUserId,
      email: 'viewer@example.com',
      role: 'VIEWER',
      tenantId,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/v2/api-keys',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        name: 'test-escalation-key',
        permissions: [Permissions.TENANT_MANAGE],
      },
    });

    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.payload);
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('VIEWER requesting a permission inside the role succeeds', async () => {
    const token = generateTestToken({
      id: mockUserId,
      email: 'viewer@example.com',
      role: 'VIEWER',
      tenantId,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/v2/api-keys',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        name: 'test-valid-viewer-key',
        permissions: [Permissions.TASK_READ],
      },
    });

    expect(response.statusCode).toBe(201);
    expect(mockApiKeyService.createApiKey).toHaveBeenCalledWith(
      mockUserId,
      'test-valid-viewer-key',
      [Permissions.TASK_READ],
    );
  });

  it('ADMIN can create a key with any enum permission', async () => {
    const token = generateTestToken({
      id: mockUserId,
      email: 'admin@example.com',
      role: 'ADMIN',
      tenantId,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/v2/api-keys',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        name: 'test-admin-key',
        permissions: [Permissions.TENANT_MANAGE],
      },
    });

    expect(response.statusCode).toBe(201);
    expect(mockApiKeyService.createApiKey).toHaveBeenCalledWith(
      mockUserId,
      'test-admin-key',
      [Permissions.TENANT_MANAGE],
    );
  });

  it('defaults omitted permissions to caller role permissions as an array', async () => {
    const token = generateTestToken({
      id: mockUserId,
      email: 'viewer@example.com',
      role: 'VIEWER',
      tenantId,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/v2/api-keys',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        name: 'test-default-perms-key',
      },
    });

    expect(response.statusCode).toBe(201);
    expect(mockApiKeyService.createApiKey).toHaveBeenCalledWith(
      mockUserId,
      'test-default-perms-key',
      RolePermissions.VIEWER,
    );
  });

  it('a key authenticated as a VIEWER with permissions ["*"] called against GET /v2/admin/ws-stats (requireRole ADMIN) and an admin route guarded by requirePermission', async () => {
    mockApiKeyService.validateApiKey.mockResolvedValue({
      user: {
        id: mockUserId,
        email: 'viewer@example.com',
        role: 'VIEWER',
        tenantId,
      },
      permissions: ['*'],
    });

    // 1. Call against GET /v2/admin/ws-stats (guarded by requireRole ADMIN)
    const wsStatsResponse = await app.inject({
      method: 'GET',
      url: '/v2/admin/ws-stats',
      headers: {
        'x-api-key': 'test-viewer-star-key',
      },
    });

    expect(wsStatsResponse.statusCode).toBe(403);

    // 2. Call against an admin route guarded by requirePermission (GET /v2/admin/audit-logs guarded by AUDIT_READ)
    const auditLogsResponse = await app.inject({
      method: 'GET',
      url: '/v2/admin/audit-logs',
      headers: {
        'x-api-key': 'test-viewer-star-key',
      },
    });

    expect(auditLogsResponse.statusCode).toBe(403);
  });

  it('does not emit a log line containing the Authorization header when calling an authenticated route', async () => {
    const consoleLogSpy = vi.spyOn(console, 'log');
    try {
      const token = generateTestToken({
        id: mockUserId,
        email: 'admin@example.com',
        role: 'ADMIN',
        tenantId,
      });

      const response = await app.inject({
        method: 'GET',
        url: '/v2/api-keys',
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      expect(response.statusCode).toBe(200);

      const hasTokenInLogs = consoleLogSpy.mock.calls.some((callArgs) =>
        callArgs.some(
          (arg) => typeof arg === 'string' && arg.includes(token),
        ),
      );
      expect(hasTokenInLogs).toBe(false);
    } finally {
      consoleLogSpy.mockRestore();
    }
  });
});
