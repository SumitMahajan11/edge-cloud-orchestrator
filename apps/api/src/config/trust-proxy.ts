import { z } from 'zod';

export const trustProxyHopsSchema = z
  .union([
    z.number().int().min(0).max(3),
    z.string().min(1, 'TRUST_PROXY_HOPS cannot be empty').pipe(z.coerce.number().int().min(0).max(3)),
  ])
  .optional();

/**
 * Resolves the effective Fastify trustProxy setting based on priority:
 * 1. Explicit TRUST_PROXY_HOPS (integer 0-3) wins if defined.
 * 2. Legacy TRUST_PROXY (string/boolean) if defined.
 * 3. Environment default: true in development, false in production.
 */
export function resolveTrustProxy(
  hops: number | undefined,
  legacy: string | undefined,
  isDevelopment: boolean,
): boolean | number | string {
  if (hops !== undefined) {
    return hops;
  }
  if (legacy !== undefined && legacy !== '') {
    return legacy;
  }
  return isDevelopment ? true : false;
}
