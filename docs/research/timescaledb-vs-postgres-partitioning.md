# TimescaleDB versus native PostgreSQL partitioning for `NodeMetric`

**Issue:** #35
**Status:** Feasibility study / Recommendation (not implemented)
**Date:** 2026-12-23 (adapted from PR #65, dated 2026-09-20)

> **Scope note:** This document is a feasibility study only. Neither native weekly partitioning with 30-day retention nor TimescaleDB is implemented in this repository.

## Conclusion

The project should keep **native PostgreSQL range partitioning as the default plan for `NodeMetric`**. TimescaleDB is not justified by node count alone. It becomes worth evaluating when the platform needs time-series capabilities that native partitioning does not provide economically, such as automated chunk management across multiple dimensions, continuous aggregates, columnar compression, or a much larger retention and analytics workload.

For the current workload, native PostgreSQL has three advantages. It does not add an extension lifecycle to the deployment. It remains close to the existing Prisma and migration model. It also addresses the immediate operational requirement—bounded retention and time-range pruning—without changing the application query interface. TimescaleDB should remain a documented migration option, not a production dependency, until a benchmark demonstrates a material improvement in the project's real queries.

## Verified repository state and workload assumptions

- **Issue estimate (not measured in this repository):** 100 nodes sending a heartbeat every 5 seconds produces 100 × (86,400 / 5) = **1,728,000 rows/day** (~1.7M rows/day). A 30-day raw retention window holds **51,840,000 rows** (~52M rows).
- **Schema (`apps/api/prisma/schema.prisma`, `model NodeMetric`, mapped to `node_metrics`):** Contains both `createdAt` and `timestamp`, a composite primary key `@@id([id, timestamp])`, an index `@@index([nodeId, timestamp(sort: Desc)])`, and an index `@@index([tenantId, createdAt])`.
- **Existing migration (`apps/api/prisma/migrations/20260428000000_partition_node_metrics/migration.sql`):** Creates a `pg_partman`-managed table partitioned by `RANGE ("timestamp")` with `'1 day'` interval and `retention = '7 days'` (`retention_keep_table = false`). That migration is **out of sync** with `schema.prisma`: it uses `timestamp` instead of `createdAt`, daily instead of weekly partitions, 7-day instead of 30-day retention, and omits the `tenantId` and `createdAt` columns (and the `(tenantId, createdAt)` index). This mismatch must be resolved before any production migration is attempted.

## Comparison

| Concern                  | Native PostgreSQL range partitioning                                    | TimescaleDB hypertable                                                                                |
| ------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Core mechanism           | Declarative partitions with explicit bounds                             | PostgreSQL table with automated time-based chunks                                                     |
| Operational dependency   | PostgreSQL only; partition creation and retention are project-managed   | PostgreSQL plus TimescaleDB extension and its version-compatible deployment path                      |
| Query compatibility      | Existing SQL and Prisma queries can continue to target the parent table | Existing SQL clients can generally query the hypertable as a regular table                            |
| Retention                | Scheduled detach/drop or a maintained cleanup job                       | Built-in scheduled retention policies (`add_retention_policy` / `drop_chunks`) drop old chunks [3]    |
| Aggregation              | Requires application queries or materialized views                      | Adds continuous aggregates and time-series-oriented functions [4]                                     |
| Multi-dimensional layout | Can be implemented with subpartitioning, but maintenance is manual [1]  | Supports time plus an optional space dimension through hypertable configuration [2]                   |
| Primary-key constraints  | A partition key must be included in a unique or primary-key constraint  | The same PostgreSQL constraint limitation applies to the underlying partitioned design                |
| Migration cost           | Correct the existing migration and maintain a partition-management job  | Install and operate the extension, then migrate the table to a hypertable with extension-specific DDL |

PostgreSQL treats a partitioned table as a virtual parent whose rows live in child partitions. Queries can prune partitions when the predicate includes the partition key, and dropping or detaching an old partition can remove large volumes of data without row-by-row deletion [1]. The tradeoff is that new partitions must be created and maintained by project-owned automation; inserts that do not match a partition fail unless a suitable partition or `DEFAULT` partition exists [1].

TimescaleDB hypertables automate time-based chunk layout and can optionally partition by another dimension. Queries continue to use the hypertable as a normal PostgreSQL table [2]. TimescaleDB provides scheduled retention policies (`add_retention_policy`) that drop complete chunks instead of deleting individual rows [3]. Note that dropping chunks on tables with active foreign keys can cause lock contention or deadlocks, and continuous aggregates require their own retention policies [3].

## Node-count threshold *(unverified planning heuristics)*

There is no defensible universal threshold such as "TimescaleDB starts at 1,000 nodes." The relevant threshold is the combination of ingest rate, retention period, query concurrency, aggregation complexity, and operator capacity.

> **Unverified:** The ranges below are planning triggers only—**not benchmarked results** or capacity guarantees in this repository.

- **Up to ~100 nodes / 30 days raw retention (~1.7M rows/day):** Native weekly partitions are the lower-risk choice.
- **~100–500 nodes:** Continue with native partitions if the primary workload is recent tenant and node range queries. Add pre-aggregated hourly data if dashboards repeatedly scan the same history.
- **Above ~500 nodes, or sustained ingest > ~10M rows/day:** Run a TimescaleDB benchmark to compare automated chunk management, compression/columnstore, and continuous aggregates against extension operational cost.
- **At any node count:** Evaluate TimescaleDB earlier if product requirements call for continuous aggregates, long compressed retention, or space-partitioned access patterns that native partition management makes difficult.

## Recommended migration path (future work)

1. Select one canonical partition key (`createdAt` vs `timestamp`) and align `schema.prisma`, write paths, and migrations.
2. Replace or fix the mismatched `20260428000000_partition_node_metrics` migration so it preserves `tenantId`, `createdAt`, foreign keys, `(tenantId, createdAt)` index, and the composite primary key requirement.
3. Use weekly partitions with a `DEFAULT` partition during rollout, plus a scheduled job that creates future partitions and detaches/drops partitions older than the configurable retention window (default: 30 days).
4. Treat any later TimescaleDB migration as a separate, benchmark-gated project run on a staging PostgreSQL instance with the same TimescaleDB major version, using dual-write or a controlled maintenance window with a rollback path.

## Benchmark acceptance criteria *(proposed, not yet run)*

Generate at least 30 days of production-shaped data with expected tenant and node distributions. Compare native weekly partitions against a TimescaleDB hypertable on identical hardware and PostgreSQL settings across recent per-node queries, tenant-wide range queries, hourly rollups, concurrent dashboard reads during heartbeat ingestion, retention cleanup, and restart/failover recovery.

A proposed adoption gate (unverified heuristic) is a 2× improvement in p95 latency on the dominant historical query or materially lower storage and cleanup cost at the target retention window, with no unacceptable write-latency or recovery regression.

## References

[1]: https://www.postgresql.org/docs/current/ddl-partitioning.html "PostgreSQL Documentation: Table Partitioning"
[2]: https://www.tigerdata.com/docs/learn/hypertables/understand-hypertables "Tiger Data (TimescaleDB) Documentation: Understand hypertables"
[3]: https://www.tigerdata.com/docs/build/data-management/data-retention/create-a-retention-policy "Tiger Data (TimescaleDB) Documentation: Add a data retention policy"
[4]: https://www.tigerdata.com/docs "Tiger Data (TimescaleDB) Documentation: Overview"
