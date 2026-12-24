import { Writable } from 'node:stream';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { getSafeRedisUrlLogMeta } from '@edgecloud/shared-kernel';

describe('Secret and connection string logging', () => {
  it('redacts Redis URL credentials and exposes only redisUrlSet and hostname', () => {
    const fakePassword = 'fake-test-password-12345';
    const meta = getSafeRedisUrlLogMeta(
      `rediss://default:${fakePassword}@cache.example.test:6379`,
    );

    expect(meta).toEqual({
      redisUrlSet: true,
      redisHost: 'cache.example.test',
    });
    expect(JSON.stringify(meta)).not.toContain(fakePassword);
  });

  it('does not log raw redisUrl or redisSentinels in API startup detection log', () => {
    const apiEntry = readFileSync(
      resolve(__dirname, '../index.ts'),
      'utf8',
    );
    const detectionIdx = apiEntry.indexOf("'Redis/DB configuration detection'");
    expect(detectionIdx).toBeGreaterThan(-1);

    const snippet = apiEntry.slice(Math.max(0, detectionIdx - 300), detectionIdx + 40);
    expect(snippet).toContain('getSafeRedisUrlLogMeta(redisUrl)');
    expect(snippet).toContain('redisSentinelsSet: Boolean(redisSentinels)');
    expect(snippet).not.toMatch(/\{\s*redisUrl,/);
    expect(snippet).not.toMatch(/\bredisSentinels,/);
  });

  it('does not log raw redisUrl in task-service Redis Streams startup log', () => {
    const taskServiceEntry = readFileSync(
      resolve(__dirname, '../../../task-service/src/index.ts'),
      'utf8',
    );
    expect(taskServiceEntry).toContain('getSafeRedisUrlLogMeta(redisUrl)');
    expect(taskServiceEntry).not.toContain('Redis Streams at ${redisUrl}');
  });

  it('configures pino redaction for connection string fields in shared-kernel logger', () => {
    const loggerSource = readFileSync(
      resolve(__dirname, '../../../../packages/shared-kernel/src/logger/index.ts'),
      'utf8',
    );
    for (const field of [
      '"redisUrl"',
      '"redisSentinels"',
      '"databaseUrl"',
      '"directUrl"',
      '"connectionString"',
      '"dsn"',
    ]) {
      expect(loggerSource).toContain(field);
    }

    // Sanity check that pino redacts those fields when configured identically
    const chunks: string[] = [];
    const dest = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });
    const testLogger = pino(
      {
        redact: {
          paths: ['redisUrl', 'redisSentinels', 'databaseUrl'],
          censor: '[REDACTED]',
        },
      },
      dest,
    );
    const fakeSecret = 'dummy-never-logged-token';
    testLogger.info({ redisUrl: `rediss://user:${fakeSecret}@host:6379` }, 'test');
    const output = chunks.join('');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain(fakeSecret);
  });
});
