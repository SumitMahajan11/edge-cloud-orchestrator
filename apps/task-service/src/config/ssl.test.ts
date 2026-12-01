import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { getDatabaseSslOptions, type DatabaseSslConfig } from "./ssl";

function expectSslOptOut(result: false | DatabaseSslConfig): void {
  expect(result).toBeTruthy();
  expect(typeof result).toBe("object");
  const config = result as DatabaseSslConfig;
  expect(Object.keys(config)).toEqual(["rejectUnauthorized"]);
  expect(config.rejectUnauthorized).toBe(false);
}

describe("getDatabaseSslOptions", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.DATABASE_SSL;
    delete process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("when passed explicit arguments", () => {
    it("returns false when SSL is off", () => {
      expect(getDatabaseSslOptions(false)).toBe(false);
      expect(getDatabaseSslOptions(false, "true")).toBe(false);
      expect(getDatabaseSslOptions(false, "false")).toBe(false);
    });

    it("returns rejectUnauthorized true when SSL is on by default", () => {
      expect(getDatabaseSslOptions(true)).toEqual({ rejectUnauthorized: true });
      expect(getDatabaseSslOptions(true, "true")).toEqual({ rejectUnauthorized: true });
      expect(getDatabaseSslOptions(true, "1")).toEqual({ rejectUnauthorized: true });
    });

    it("returns rejectUnauthorized false when the opt-out is set to 'false'", () => {
      const result = getDatabaseSslOptions(true, "false");
      expectSslOptOut(result);
    });
  });

  describe("when reading from environment variables", () => {
    it("returns false when DATABASE_SSL is not set or false", () => {
      expect(getDatabaseSslOptions()).toBe(false);

      process.env.DATABASE_SSL = "false";
      expect(getDatabaseSslOptions()).toBe(false);
    });

    it("returns rejectUnauthorized true when DATABASE_SSL is true and opt-out is not false", () => {
      process.env.DATABASE_SSL = "true";
      expect(getDatabaseSslOptions()).toEqual({ rejectUnauthorized: true });

      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = "true";
      expect(getDatabaseSslOptions()).toEqual({ rejectUnauthorized: true });
    });

    it("returns rejectUnauthorized false when DATABASE_SSL is true and opt-out is false", () => {
      process.env.DATABASE_SSL = "true";
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = "false";
      const result = getDatabaseSslOptions();
      expectSslOptOut(result);
    });
  });
});
