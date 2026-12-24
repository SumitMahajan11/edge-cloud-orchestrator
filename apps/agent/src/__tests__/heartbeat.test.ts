import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.VITEST = "true";
  process.env.NODE_ID = "edge-test-01";
  process.env.ORCHESTRATOR_URL = "http://127.0.0.1:3091";
  process.env.REQUEST_SIGNATURE_SECRET = "t".repeat(32);
});

import { sendHeartbeat, startHeartbeatLoop } from "../index";

describe("Node agent heartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends nothing when NODE_DB_ID is not set", () => {
    const fetchMock = vi.fn();
    const timer = startHeartbeatLoop(
      "http://127.0.0.1:3091",
      undefined,
      10000,
      fetchMock as unknown as typeof fetch,
    );

    expect(timer).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs heartbeat with unix seconds timestamp, status online, and x-node-id header", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"status":"OK"}',
    });

    const ok = await sendHeartbeat(
      "http://127.0.0.1:3091/",
      "node-db-uuid-123",
      fetchMock as unknown as typeof fetch,
    );

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:3091/v2/agents/heartbeat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-node-id": "node-db-uuid-123",
        },
        body: JSON.stringify({
          timestamp: Math.floor(Date.now() / 1000),
          status: "online",
        }),
      },
    );
  });

  it("sends immediately and every 10s when NODE_DB_ID is set", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"status":"OK"}',
    });

    const timer = startHeartbeatLoop(
      "http://127.0.0.1:3091",
      "node-db-uuid-456",
      10000,
      fetchMock as unknown as typeof fetch,
    );

    expect(timer).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    if (timer) {
      clearInterval(timer);
    }
  });

  it("returns false when heartbeat request fails or throws", async () => {
    const failResMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });
    expect(
      await sendHeartbeat(
        "http://127.0.0.1:3091",
        "bad-node",
        failResMock as unknown as typeof fetch,
      ),
    ).toBe(false);

    const throwMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    expect(
      await sendHeartbeat(
        "http://127.0.0.1:3091",
        "bad-node",
        throwMock as unknown as typeof fetch,
      ),
    ).toBe(false);
  });
});
