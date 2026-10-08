import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { resolveTrustProxy, trustProxyHopsSchema } from '../config/trust-proxy.js';

describe('TRUST_PROXY_HOPS Resolver and Schema', () => {
  describe('resolveTrustProxy resolver logic', () => {
    it('returns false when hops is unset in production mode with no legacy proxy setting', () => {
      const result = resolveTrustProxy(undefined, undefined, false);
      expect(result).toBe(false);
    });

    it('returns true when hops is unset in development mode with no legacy proxy setting', () => {
      const result = resolveTrustProxy(undefined, undefined, true);
      expect(result).toBe(true);
    });

    it('returns hops number (1) when hops=1 regardless of development/production mode', () => {
      expect(resolveTrustProxy(1, undefined, false)).toBe(1);
      expect(resolveTrustProxy(1, undefined, true)).toBe(1);
    });

    it('returns hops number (0) when hops=0 regardless of development/production mode', () => {
      expect(resolveTrustProxy(0, undefined, false)).toBe(0);
      expect(resolveTrustProxy(0, undefined, true)).toBe(0);
    });

    it('hops wins over legacy TRUST_PROXY setting when both are present', () => {
      const result = resolveTrustProxy(2, '127.0.0.1', false);
      expect(result).toBe(2);
    });

    it('falls back to legacy TRUST_PROXY when hops is undefined', () => {
      const result = resolveTrustProxy(undefined, '10.0.0.1', false);
      expect(result).toBe('10.0.0.1');
    });
  });

  describe('trustProxyHopsSchema Zod validation', () => {
    it('accepts undefined, 0, 1, 2, 3 as numbers or valid strings', () => {
      expect(trustProxyHopsSchema.parse(undefined)).toBeUndefined();
      expect(trustProxyHopsSchema.parse('0')).toBe(0);
      expect(trustProxyHopsSchema.parse('1')).toBe(1);
      expect(trustProxyHopsSchema.parse('2')).toBe(2);
      expect(trustProxyHopsSchema.parse('3')).toBe(3);
      expect(trustProxyHopsSchema.parse(0)).toBe(0);
      expect(trustProxyHopsSchema.parse(1)).toBe(1);
      expect(trustProxyHopsSchema.parse(3)).toBe(3);
    });

    it('rejects empty string, out-of-range numbers, negative numbers, and non-numeric strings', () => {
      expect(() => trustProxyHopsSchema.parse('')).toThrow();
      expect(() => trustProxyHopsSchema.parse('4')).toThrow();
      expect(() => trustProxyHopsSchema.parse('-1')).toThrow();
      expect(() => trustProxyHopsSchema.parse('abc')).toThrow();
      expect(() => trustProxyHopsSchema.parse(4)).toThrow();
      expect(() => trustProxyHopsSchema.parse(-1)).toThrow();
    });
  });

  describe('Fastify inject integration using resolver output', () => {
    it('with resolver output for hops=1, request with X-Forwarded-For "203.0.113.9, 198.51.100.7" resolves request.ip to 198.51.100.7', async () => {
      const effectiveTrustProxy = resolveTrustProxy(1, undefined, false);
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
      expect(body.ip).toBe('198.51.100.7');
    });

    it('with resolver output for hops=0, request with X-Forwarded-For "203.0.113.9, 198.51.100.7" ignores the header and resolves to socket IP', async () => {
      const effectiveTrustProxy = resolveTrustProxy(0, undefined, false);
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
      expect(body.ip).toBe('127.0.0.1');
      expect(body.ip).not.toBe('198.51.100.7');
    });

    it('with resolver output for hops unset in production, request with X-Forwarded-For "203.0.113.9, 198.51.100.7" ignores the header', async () => {
      const effectiveTrustProxy = resolveTrustProxy(undefined, undefined, false);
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
      expect(body.ip).toBe('127.0.0.1');
      expect(body.ip).not.toBe('198.51.100.7');
      expect(body.ip).not.toBe('203.0.113.9');
    });
  });
});
