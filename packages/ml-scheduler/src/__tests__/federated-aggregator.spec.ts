import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { FederatedAggregator } from "../federated-aggregator";

describe("FederatedAggregator metadata", () => {
  it("writes mae: null and mae_status: 'not evaluated' instead of a hardcoded value", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-agg-test-"));
    try {
      const weights = new Float32Array(4);
      weights.set([0.1, 0.2, 0.3, 0.4]);
      const weightsBuf = Buffer.from(weights.buffer);

      const mockPrisma = {
        federatedRound: {
          findUnique: vi.fn().mockResolvedValue({
            id: "round-1",
            status: "RUNNING",
            submissions: [
              { nodeId: "node-1", sampleCount: 10, weightsUrl: "s3://w1" },
            ],
          }),
          update: vi.fn().mockResolvedValue({}),
        },
      };

      const mockStorage = {
        downloadWeights: vi.fn().mockResolvedValue(weightsBuf),
        uploadWeights: vi.fn().mockResolvedValue({ url: "s3://new" }),
      };

      const mockRegistry = {
        MODEL_DIR: tmpDir,
        getActiveModel: vi.fn().mockResolvedValue(null),
        promoteModel: vi.fn().mockResolvedValue(undefined),
      };

      const aggregator = new FederatedAggregator(
        mockPrisma as never,
        mockStorage as never,
        mockRegistry as never,
      );

      const version = await aggregator.aggregate("round-1");
      const metaPath = path.join(tmpDir, `model_${version}.json`);
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));

      expect(meta.mae).toBeNull();
      expect(meta.mae_status).toBe("not evaluated");
      expect(meta.mae).not.toBe(0.08);
      expect(mockRegistry.promoteModel).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
