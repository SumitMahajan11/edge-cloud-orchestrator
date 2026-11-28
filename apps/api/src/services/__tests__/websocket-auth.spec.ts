import { WebSocketManager } from '../websocket-manager';
import jwt from 'jsonwebtoken';

const { TEST_SECRET } = vi.hoisted(() => ({
  TEST_SECRET: 'a'.repeat(32),
}));

vi.mock('../../config/env', () => ({
  env: {
    JWT_SECRET: TEST_SECRET,
    JWT_ISSUER: 'edge-cloud-orchestrator',
    JWT_AUDIENCE: 'edge-cloud-clients',
    NODE_ENV: 'test',
  },
}));

describe('WebSocketManager Authentication', () => {
  let wsManager: WebSocketManager;
  let mockLogger: any;

  beforeEach(() => {
    mockLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    };
    wsManager = new WebSocketManager(mockLogger as any);
  });

  const signToken = (payload: object, options: jwt.SignOptions = {}) => {
    return jwt.sign(
      payload,
      TEST_SECRET,
      {
        issuer: 'edge-cloud-orchestrator',
        audience: 'edge-cloud-clients',
        algorithm: 'HS256',
        ...options,
      },
    );
  };

  it('should accept connection with valid JWT in query parameter', async () => {
    const token = signToken({ id: 'user-1', email: 'test@example.com', role: 'ADMIN' });
    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1, // OPEN
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${token}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).not.toHaveBeenCalled();
    expect(mockWs.send).toHaveBeenCalledWith(
      expect.stringContaining('connected'),
    );

    // Check if client is stored and authenticated
    const clients = (wsManager as any).clients;
    expect(clients.size).toBe(1);
    const client = Array.from(clients.values())[0] as any;
    expect(client.isAuthenticated).toBe(true);
    expect(client.userId).toBe('user-1');
  });

  it('should accept connection with valid JWT in Authorization header', async () => {
    const token = signToken({ id: 'user-2', email: 'test@example.com', role: 'ADMIN' });
    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1, // OPEN
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: '/ws',
      headers: {
        host: 'localhost',
        authorization: `Bearer ${token}`,
      },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).not.toHaveBeenCalled();
    expect(mockWs.send).toHaveBeenCalledWith(
      expect.stringContaining('connected'),
    );

    const clients = (wsManager as any).clients;
    const client = Array.from(clients.values())[0] as any;
    expect(client.userId).toBe('user-2');
  });

  it('should reject connection with no token', async () => {
    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: '/ws',
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with invalid token', async () => {
    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: '/ws?token=invalid-token',
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with tampered payload', async () => {
    const validToken = signToken({ id: 'user-1', email: 'test@example.com', role: 'ADMIN' });
    const parts = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'SUPER_ADMIN' }),
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${tamperedToken}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with wrong audience', async () => {
    const token = signToken(
      { id: 'user-1', email: 'test@example.com', role: 'ADMIN' },
      { audience: 'wrong-audience' },
    );

    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${token}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with wrong issuer', async () => {
    const token = signToken(
      { id: 'user-1', email: 'test@example.com', role: 'ADMIN' },
      { issuer: 'wrong-issuer' },
    );

    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${token}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with expired token', async () => {
    const token = signToken(
      { id: 'user-1', email: 'test@example.com', role: 'ADMIN' },
      { expiresIn: '-10s' },
    );

    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${token}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });

  it('should reject connection with alg "none" token', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        id: 'user-1',
        email: 'test@example.com',
        role: 'ADMIN',
        iss: 'edge-cloud-orchestrator',
        aud: 'edge-cloud-clients',
      }),
    ).toString('base64url');
    const noneToken = `${header}.${payload}.`;

    const mockWs = {
      on: vi.fn(),
      send: vi.fn(),
      readyState: 1,
      close: vi.fn(),
    } as any;

    const mockReq = {
      url: `/ws?token=${noneToken}`,
      headers: { host: 'localhost' },
    } as any;

    wsManager.handleConnection(mockWs, mockReq);

    expect(mockWs.close).toHaveBeenCalledWith(4001, 'Unauthorized');
    expect((wsManager as any).clients.size).toBe(0);
  });
});
