import { describe, expect, it } from "vitest";
import {
  extractUrlHostname,
  getSafeRedisUrlLogMeta,
} from "./url-sanitize.js";

describe("url-sanitize", () => {
  describe("extractUrlHostname", () => {
    it("returns undefined for empty or missing input", () => {
      expect(extractUrlHostname(undefined)).toBeUndefined();
      expect(extractUrlHostname(null)).toBeUndefined();
      expect(extractUrlHostname("")).toBeUndefined();
      expect(extractUrlHostname("   ")).toBeUndefined();
    });

    it("extracts hostname without credentials or query params", () => {
      expect(
        extractUrlHostname(
          "rediss://default:super-secret-pass@example-redis.upstash.io:6379?token=abc",
        ),
      ).toBe("example-redis.upstash.io");
    });

    it("handles quoted URLs", () => {
      expect(
        extractUrlHostname('"redis://user:pass@cache.internal:6379"'),
      ).toBe("cache.internal");
    });

    it("returns undefined for unparseable strings instead of leaking them", () => {
      expect(extractUrlHostname("not-a-url-with-secret-pass")).toBeUndefined();
    });
  });

  describe("getSafeRedisUrlLogMeta", () => {
    it("reports redisUrlSet: false when unset", () => {
      expect(getSafeRedisUrlLogMeta(undefined)).toEqual({ redisUrlSet: false });
      expect(getSafeRedisUrlLogMeta(null)).toEqual({ redisUrlSet: false });
      expect(getSafeRedisUrlLogMeta("")).toEqual({ redisUrlSet: false });
      expect(getSafeRedisUrlLogMeta("   ")).toEqual({ redisUrlSet: false });
    });

    it("reports only redisUrlSet and redisHost for URLs with passwords", () => {
      const secret = "s3cr3t:p@ssword-value";
      const url = `rediss://default:${encodeURIComponent(secret)}@my-redis.example.com:6379?password=leak`;
      const meta = getSafeRedisUrlLogMeta(url);

      expect(meta).toEqual({
        redisUrlSet: true,
        redisHost: "my-redis.example.com",
      });

      const serialized = JSON.stringify(meta);
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain("s3cr3t");
      expect(serialized).not.toContain("default");
      expect(serialized).not.toContain("leak");
      expect(serialized).not.toContain("rediss://");
    });

    it("never leaks raw value when URL parsing fails", () => {
      const invalid = "secret-password-inside-malformed-string";
      const meta = getSafeRedisUrlLogMeta(invalid);

      expect(meta).toEqual({ redisUrlSet: true });
      expect(JSON.stringify(meta)).not.toContain(invalid);
    });
  });
});
