import { describe, it, expect } from "vitest";
import Fastify from "fastify";
import jwt from "jsonwebtoken";
import { createAuthMiddleware, generateToken } from "../auth.js";

const JWT_SECRET = "a".repeat(32);
const ISSUER = "edge-cloud-orchestrator";
const AUDIENCE = "edge-cloud-clients";

describe("shared-kernel auth middleware", () => {
  async function buildApp(config = { jwtSecret: JWT_SECRET }) {
    const app = Fastify();
    const authMiddleware = createAuthMiddleware(config);
    app.addHook("preHandler", authMiddleware);
    app.get("/test", async (request) => {
      return { user: request.user };
    });
    return app;
  }

  it("should accept a valid token generated with generateToken", async () => {
    const app = await buildApp();
    const token = generateToken(
      { id: "u-1", email: "u1@test.com", role: "ADMIN" },
      JWT_SECRET,
    );

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.user.id).toBe("u-1");
  });

  it("should reject tampered payload", async () => {
    const app = await buildApp();
    const token = generateToken(
      { id: "u-1", email: "u1@test.com", role: "VIEWER" },
      JWT_SECRET,
    );
    const parts = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ id: "u-1", email: "u1@test.com", role: "ADMIN", iss: ISSUER, aud: AUDIENCE }),
    ).toString("base64url");
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${tamperedToken}` },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.payload).code).toBe("AUTH_INVALID_TOKEN");
  });

  it("should reject wrong audience", async () => {
    const app = await buildApp();
    const token = jwt.sign(
      { id: "u-1", email: "u1@test.com", role: "ADMIN", permissions: ["*"] },
      JWT_SECRET,
      { issuer: ISSUER, audience: "wrong-aud", algorithm: "HS256" },
    );

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.payload).code).toBe("AUTH_INVALID_TOKEN");
  });

  it("should reject wrong issuer", async () => {
    const app = await buildApp();
    const token = jwt.sign(
      { id: "u-1", email: "u1@test.com", role: "ADMIN", permissions: ["*"] },
      JWT_SECRET,
      { issuer: "wrong-iss", audience: AUDIENCE, algorithm: "HS256" },
    );

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.payload).code).toBe("AUTH_INVALID_TOKEN");
  });

  it("should reject expired token", async () => {
    const app = await buildApp();
    const token = jwt.sign(
      { id: "u-1", email: "u1@test.com", role: "ADMIN", permissions: ["*"] },
      JWT_SECRET,
      { issuer: ISSUER, audience: AUDIENCE, algorithm: "HS256", expiresIn: "-10s" },
    );

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.payload).code).toBe("AUTH_INVALID_TOKEN");
  });

  it("should reject alg 'none' token", async () => {
    const app = await buildApp();
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ id: "u-1", email: "u1@test.com", role: "ADMIN", iss: ISSUER, aud: AUDIENCE }),
    ).toString("base64url");
    const noneToken = `${header}.${payload}.`;

    const res = await app.inject({
      method: "GET",
      url: "/test",
      headers: { authorization: `Bearer ${noneToken}` },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.payload).code).toBe("AUTH_INVALID_TOKEN");
  });
});
