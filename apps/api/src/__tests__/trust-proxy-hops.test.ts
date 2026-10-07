import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';

describe('TRUST_PROXY_HOPS Behavior with Fastify Inject', () => {
  it('with hops=1, a request carrying X-Forwarded-For "203.0.113.9, 198.51.100.7" gives request.ip equal to the address added by the last proxy hop (198.51.100.7)', async () => {
    const hops = 1;
    const app = Fastify({
      trustProxy: hops,
    });

    app.get('/ip-test', async (request) => {
      return { ip: request.ip, ips: request.ips };
    });

    const res = await app.inject({
      method: 'GET',
      url: '/ip-test',
      headers: {
        'x-forwarded-for': '203.0.113.9, 198.51.100.7',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ip).toBe('198.51.100.7');
  });

  it('with hops unset in production mode, request.ip ignores the X-Forwarded-For header', async () => {
    const isProduction = true;
    const trustProxyHops = undefined;
    const trustProxyLegacy = undefined;

    // Production default when neither TRUST_PROXY_HOPS nor TRUST_PROXY is set
    const effectiveTrustProxy =
      trustProxyHops !== undefined
        ? trustProxyHops
        : trustProxyLegacy || (!isProduction ? true : false);

    const app = Fastify({
      trustProxy: effectiveTrustProxy,
    });

    app.get('/ip-test', async (request) => {
      return { ip: request.ip, ips: request.ips };
    });

    const res = await app.inject({
      method: 'GET',
      url: '/ip-test',
      headers: {
        'x-forwarded-for': '203.0.113.9, 198.51.100.7',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    // In production without trustProxy, Fastify ignores X-Forwarded-For and falls back to socket IP (127.0.0.1 in inject)
    expect(body.ip).toBe('127.0.0.1');
    expect(body.ip).not.toBe('198.51.100.7');
    expect(body.ip).not.toBe('203.0.113.9');
  });

  it('validates TRUST_PROXY_HOPS as integer 0-3 and rejects empty string or invalid values', async () => {
    const { z } = await import('zod');
    const hopSchema = z
      .union([
        z.number().int().min(0).max(3),
        z.string().min(1, 'TRUST_PROXY_HOPS cannot be empty').pipe(z.coerce.number().int().min(0).max(3)),
      ])
      .optional();

    expect(hopSchema.parse(undefined)).toBeUndefined();
    expect(hopSchema.parse('0')).toBe(0);
    expect(hopSchema.parse('1')).toBe(1);
    expect(hopSchema.parse('3')).toBe(3);
    expect(hopSchema.parse(2)).toBe(2);

    expect(() => hopSchema.parse('')).toThrow();
    expect(() => hopSchema.parse('4')).toThrow();
    expect(() => hopSchema.parse('-1')).toThrow();
    expect(() => hopSchema.parse('abc')).toThrow();
  });
});
