# Federated learning feasibility across heterogeneous edge agents

**Issue:** #36
**Status:** Feasibility study / Recommendation (not implemented)
**Date:** 2026-12-23 (adapted from PR #66, dated 2026-09-20)

> **Scope note:** This document is a feasibility study only. End-to-end federated learning across heterogeneous Rust edge agents is **not implemented**. Existing repository code covers central aggregation scaffolding and a standalone simulation script (`scripts/fl-simulator.ts`).

## Conclusion

Federated learning is **feasible as a staged research project**, but the exact proposal—Rust agents using `tract-onnx` while a TypeScript service aggregates TensorFlow.js weights—is **not a drop-in FedAvg implementation**. `tract-onnx` is an ONNX inference runtime; it does not provide the local training loop, optimizer, gradient computation, or model-update contract required by FedAvg.

If the Rust agent must train locally, the project needs a separate training-capable Rust stack or a constrained numerical training implementation. The pilot should start with a small dense scheduling model matching the scheduler's 12-feature shape, use weighted FedAvg as a baseline, and evaluate FedProx if device or data heterogeneity causes unstable convergence.

## Verified repository fit

- **ML scheduler (`packages/ml-scheduler/package.json`):** Depends on `@tensorflow/tfjs-node` (`^4.15.0`).
- **Central aggregator (`packages/ml-scheduler/src/federated-aggregator.ts`):** Implements sample-count-weighted delta aggregation (`Float32Array` flat buffers), constructs a dense TensorFlow.js sequential model with 12 input features (layer shapes `[12, 32]`, `[32]`, `[32, 16]`, `[16]`, `[16, 1]`, `[1]` — 961 parameters total), and uploads weights via `ModelStorageService`. *Note: aggregation does not run a held-out evaluation dataset; metadata records `mae: null` and `mae_status: "not evaluated"`, and `promoteModel()` is skipped so unevaluated models remain candidates only.*
- **Database models (`apps/api/prisma/schema.prisma`):** Defines `FederatedRound` and `FederatedWeightSubmission`.
- **API routes:** `apps/api/src/routes/ml.ts` exposes `/federated/weights/upload` and triggers `FederatedAggregator`, and `apps/api/src/routes/federated-learning.ts` exposes `/models/:id/weights`.
- **Simulation:** `scripts/fl-simulator.ts` exists for simulation-only experiments.
- **Rust edge agent (`apps/agent/Cargo.toml`):** Depends on `tract-onnx = "0.21"`, `serde`, `serde_json`, `reqwest`, and related runtime crates. **No training framework or optimizer is present.**
- **Model interchange gap:** The central model is serialized as TensorFlow.js model JSON plus flat `Float32Array` binary buffers, which is not the same interchange format as an ONNX graph with ONNX initializers.

## Why plain FedAvg is insufficient

FedAvg aggregates client model updates weighted by local sample count. Edge deployments face two kinds of heterogeneity:

- **System heterogeneity:** Differences in CPU architecture, memory, power limits, network quality, and client dropout before round completion.
- **Statistical heterogeneity:** Different nodes observe non-IID workloads, task mixes, regions, and traffic patterns.

**FedProx** generalizes FedAvg by allowing variable local work and adding a proximal term to the local objective so local updates do not diverge too far from the global model; its authors report more stable convergence under heterogeneity [1]. **SCAFFOLD** uses control variates to correct client drift under non-IID data and can reduce communication rounds [2]. It should be treated as a later experiment rather than a requirement for a first pilot.

## Cross-runtime model and serialization design *(proposed, not implemented)*

Central services and edge agents should exchange a signed manifest alongside update bytes rather than an opaque TensorFlow.js directory or untyped buffer:

| Field                            | Purpose                                                   |
| -------------------------------- | --------------------------------------------------------- |
| `modelId`                        | Identifies the model family being trained                 |
| `baseVersion`                    | Prevents applying an update to the wrong global model     |
| `featureSchemaVersion`           | Prevents incompatible feature ordering or scaling         |
| `tensorSchema`                   | Ordered tensor names, shapes, dtype, and byte order       |
| `sampleCount`                    | Provides the FedAvg weight, subject to server-side limits |
| `localSteps`                     | Makes system heterogeneity observable                     |
| `createdAt` and `expiresAt`      | Prevents stale replayed updates                           |
| `artifactDigest`                 | Verifies the uploaded update bytes                        |
| `signatureKeyId` and `signature` | Authenticates the submitting agent                        |

For a small dense model, the update payload can be a deterministic sequence of little-endian `float32` tensors described by the manifest. Any TensorFlow.js-to-ONNX conversion for inference distribution via `tract-onnx` should be validated for numerical parity on a fixed corpus before admitting clients to a round.

TensorFlow Federated [3] is suitable for off-device Python simulation and algorithm evaluation, not for embedding inside the Rust agent. For reference on running federated workloads across resource-constrained embedded hardware (e.g., Raspberry Pi), see Flower's embedded-devices example [5].

## Privacy and security requirements *(proposed, not implemented)*

Federated learning does not guarantee privacy simply because raw data remains on the edge. NIST documents attacks—such as model inversion and reconstruction—that can extract sensitive information from shared model updates or final trained weights [4].

A pilot should require authenticated transport (e.g., mTLS), agent authorization, signed manifests, replay protection, bounded sample counts, per-tenant round isolation, norm clipping, and rejection of non-finite values before averaging. Strong privacy guarantees require additional protocols such as secure aggregation or differential privacy, neither of which is implemented today.

## Recommended staged approach (future work)

- **Stage 0 (simulation):** Compare FedAvg, FedProx, and a centralized baseline on non-IID synthetic workloads using the 12-feature schema.
- **Stage 1 (central protocol):** Add versioned update manifests and validation around `FederatedAggregator` (reject stale base versions, shape mismatches, non-finite values, and excessive update norms).
- **Stage 2 (single reference client):** Implement one training-capable edge client prototype (separate from `tract-onnx` inference) to produce signed manifests and update artifacts.
- **Stage 3 (heterogeneous canary):** Enroll a small group of agents with varied CPU/network profiles; start with FedAvg and evaluate FedProx if instability appears.
- **Stage 4 (production controls):** Add secure aggregation, differential privacy if required, key rotation, audit retention, tenant quotas, and explicit operator approval before promoting models to production.

## References

[1]: https://proceedings.mlsys.org/paper/2020/hash/1f5fe83998a09396ebe6477d9475ba0c-Abstract.html "Federated Optimization in Heterogeneous Networks — MLSys 2020"
[2]: https://proceedings.mlr.press/v119/karimireddy20a.html "SCAFFOLD: Stochastic Controlled Averaging for Federated Learning — PMLR 119"
[3]: https://www.tensorflow.org/federated "TensorFlow Federated: Machine Learning on Decentralized Data"
[4]: https://www.nist.gov/blogs/cybersecurity-insights/privacy-attacks-federated-learning "NIST: Privacy Attacks in Federated Learning"
[5]: https://flower.ai/docs/examples/embedded-devices.html "Flower: Federated AI with Embedded Devices"
