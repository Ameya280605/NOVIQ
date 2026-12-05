# Module 17: Final Deployment Readiness

**Review date:** 2026-12-05

**Review type:** Repository and CI readiness review; no live provider or deployment audit.

**Targeted update:** 2026-12-05 — made relationship test discovery database-isolated, ran standard and backend test discovery, and recorded existing hosted CI and release-tag limitations. AWS deployment and account-state findings remain unchanged.

## Final verdict

- **Student-project status: Complete for coursework/demo scope, not production-ready.**
  Standard and backend test discovery pass, and the existing hosted build/CI
  run passed. The local Compose runtime and release-tag validation remain
  unverified.
- **Hosted deployment under strict ₹0/no-card/no-billing rules: Blocked.** No
  verified provider combination covers the API, PostgreSQL, Redis, Celery
  worker, Beat scheduler, and compatible document storage under those
  constraints. Do not provision hosted services.
- **Local Docker Compose demo: Partially ready.** The repository defines the
  complete local service topology, migrations, persistent local database and
  Redis volumes, health checks for PostgreSQL/Redis/API, and basic HTTP
  metrics. This is suitable only for a trusted local demo with synthetic
  data, after the operator validates the local environment. It is not a
  durable or production-ready deployment, and it was not started or
  integration-tested during this review.
- **Production AWS: Not ready.** The AWS architecture is a proposal, not a
  deployment configuration. No AWS infrastructure-as-code, IAM policies,
  secrets integration, deployment pipeline, backup configuration, or
  monitoring configuration were found in the repository. Live account state
  was not inspected. AWS services and their
  networking/observability costs conflict with the current strict budget.
  Future AWS work requires separate funding and authorization; this review
  made no account changes or provisioning.

## Status key

- **Implemented:** The capability exists in repository code or configuration;
  this does not imply it is deployed or independently verified.
- **Partially Implemented:** Some application or local-demo capability
  exists, but production controls, validation, or operational coverage are
  missing.
- **Planned:** Described as a future architecture or requirement only.
- **Blocked:** A known constraint or unresolved dependency prevents approval.
- **Not Assessed:** A live provider/account state was not assessed; no live
  account was inspected or changed, and no provider provisioning was
  authorized.

Unless stated otherwise, “not found” and “not configured” refer to the
repository and its documentation; no live AWS or hosted-provider account was
inspected.

## Readiness matrix

| Area | Status | Evidence, gaps, and consequence |
| --- | --- | --- |
| Local Compose topology | **Implemented** | [compose.yaml](../compose.yaml) defines PostgreSQL, Redis, a one-shot Alembic migration, API, worker, and Beat as separate services. PostgreSQL and Redis use named local volumes. This verifies configuration exists, not that it was launched or that the host has adequate resources. |
| Local demo readiness | **Partially Implemented** | PostgreSQL uses `pg_isready`, Redis uses `PING`, and the API Compose health check probes `/health/live`. The API publishes `8000:8000`, which may expose it on host interfaces; run only on a trusted host/network. Worker and Beat have no Compose health checks. Volumes are not backups, Compose has no log-retention/rotation policy, and the same `.env` is passed to the migration, API, worker, and Beat containers. |
| API authentication | **Partially Implemented** | Passwords are bcrypt-hashed and bearer tokens use HS256 with a one-hour expiry. Role checks re-read the user and current tenant/role from PostgreSQL. Startup checks JWT secret length and character diversity, but the application does not generate/entropy-test the key or implement issuer/audience checks, key rollover, or token revocation. No MFA or production secret-delivery configuration is evidenced. See [jwt.py](../backend/app/utils/jwt.py), [security.py](../backend/app/utils/security.py), and [roles.py](../backend/app/utils/roles.py). |
| Tenant isolation | **Partially Implemented** | Tenant-scoped API checks and composite tenant foreign keys exist, including for document relationships. No PostgreSQL RLS policies were found in the checked models/migrations; isolation is application-enforced. This review did not exhaustively verify every route and background-task path. |
| PostgreSQL and Alembic | **Partially Implemented** | SQLAlchemy connects through `DATABASE_URL`; Alembic uses `NullPool` for migrations. TLS/pool-recovery options are not set in the application, and runtime and migration share one URL. No selected hosted provider connection, production migration, backup policy, or restore was validated. See [database.py](../backend/app/database.py) and [env.py](../alembic/env.py). |
| Document storage | **Partially Implemented** | boto3 SigV4 presigning, opaque `documents/<uuid>` keys, short-lived URLs, and SSE headers are implemented. The API authorizes before signing, but upload completion checks metadata (type/size), not file bytes or returned encryption metadata. The current SSE header is documented as unsupported by Supabase Storage and Cloudflare R2 S3 APIs. No repository deployment configuration or test establishes a production bucket, workload role, bucket policy, or end-to-end AWS S3 compatibility; live account state was not inspected. See [s3_storage.py](../backend/app/services/s3_storage.py) and [documents_routes.py](../backend/app/routes/documents_routes.py). |
| Zero-cost hosted provider coverage | **Blocked** | The provider audit retains only component-level conditional candidates (Neon/Supabase for PostgreSQL, Upstash for Redis, GHCR for images). It rejects the audited Northflank and Back4app paths and documents Cloudflare R2 payment-method and SSE-header blockers. Supabase card/quota behavior remains account-dependent. No combination is verified for the full NOVIQ service set. See [module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md). |
| AWS network and application architecture | **Planned** | The two-AZ VPC, ALB, private application/data subnets, EC2, RDS, ElastiCache, S3, ECR, and SSM design is prose only; no IaC is tracked, and live account state was not inspected. Region, CIDRs, security groups, DNS, certificates, endpoint policies, egress, scaling, and RTO/RPO are undecided. NAT gateways are billed hourly and per GB; interface endpoints are billed per AZ-hour and processed GB. S3 gateway endpoints have no additional endpoint charge, but other service/data-transfer costs remain. |
| AWS IAM and secrets | **Planned** | boto3 uses its standard credential provider chain, but no AWS role, policy, trust relationship, Secrets Manager integration, or secret rotation is defined in repository code/configuration. Live account state was not inspected. Least-privilege runtime, migration, CI/deployment, rotation, and human roles are architecture requirements only. |
| Docker image and release supply chain | **Partially Implemented** | The image uses a non-root user, excludes `.env`, and sets OCI version/revision labels from build arguments. `python:3.12-slim` remains a mutable base tag. `requirements.txt` remains the range input, but [requirements.lock](../requirements.lock) and [requirements-dev.lock](../requirements-dev.lock) provide hash-locked installs, and Docker installs the runtime lock. [Backend CI](../.github/workflows/backend-ci.yml) runs tests, Ruff, and mypy on PRs and pushes to `main`, and performs a build-only Docker build with OCI label checks; release-tag runs also validate annotated SemVer tags against the source SHA. It does not publish or deploy images. SemVer, annotated tags, image digests, and migration rollback are documented in [the release process](./module-18-release-process.md) and [the migration guide](./module-18-migration-rollback.md). No registry publishing/deployment workflow, IaC, image/dependency scanning, signing, or artifact provenance is configured. See [Dockerfile](../Dockerfile), [.dockerignore](../.dockerignore), and [requirements.txt](../requirements.txt). |
| Logging, health, and metrics | **Partially Implemented** | Request IDs are returned and attached as log-record extras, but no repository formatter/exporter proves those fields reach a durable sink. Middleware records generic 500 status/outcome without traceback and suppresses logger failures. `/health/ready` checks PostgreSQL, Redis, and Celery worker ping, not Beat. `/metrics` exposes only in-memory HTTP counters/errors/latency; data resets on restart and is not aggregated across processes. There is no queue/task/Beat/host telemetry, alerting, or notification configuration. See [middleware.py](../backend/app/middleware.py), [metrics.py](../backend/app/metrics.py), and [health_routes.py](../backend/app/routes/health_routes.py). |
| Backups, recovery, and continuity | **Blocked** | Local volumes are not backups. No repository configuration or test evidence establishes independent database/object-storage backups, a tested restore, recovery objective, retention policy, or production failover procedure. The free-provider review documents database and storage recovery limitations. AWS RDS backups and Multi-AZ are future configuration requirements, not current safeguards; confirm current backup allowances and charges if AWS is separately approved. |
| Incident response and runbooks | **Partially Implemented** | [module-17-security-mapping.md](./module-17-security-mapping.md) documents future credential containment/rotation steps. No repository configuration implements rotation workflows or monitoring alerts, and service-specific responders, escalation schedules, and tested operational runbooks are not evidenced. CloudTrail Event history is available by default in AWS for 90 days of management events, but not S3 object data events; trails/event data stores do not log data events by default, and enabling them incurs charges. |
| Live AWS/provider state | **Not Assessed** | No AWS/provider account was inspected or changed, and no cloud resources were provisioned. The review does not certify account eligibility, payment-method status, billing state, IAM configuration, or deployed security controls. |

## Cross-document reconciliation

- The AWS architecture is a future production proposal; the cost-safety
  document prohibits AWS resources for the current student/demo budget. These
  are separate deployment targets, not a claim that AWS is free.
- CloudTrail's default 90-day management-event history is distinct from an
  ongoing trail/archive and S3 object data events. The architecture and
  security mapping now make this distinction; S3 data events are off by
  default and billed when enabled.
- The AWS network design's endpoint guidance is conceptual: NAT gateways and
  interface endpoints have usage charges, while S3 gateway endpoints have no
  additional endpoint charge. Per-service endpoint, data-transfer, Region,
  and security-group requirements still need design-time verification.
- Local Compose health checks and `/metrics` are not equivalent to durable
  production monitoring. The Compose/API configuration is explicitly limited
  to local demo use; no provider monitoring or production control is implied.
- The free-provider table describes component-level candidates only. It does
  not contradict the finding that no complete hosted stack is verified under
  strict no-card/no-billing requirements.

## Major blockers and production risks

1. **Budget and service coverage:** The complete hosted stack has no verified
   strict-zero/no-card option. The AWS design is outside the approved budget;
   free-tier allowances, alerts, and credits are not hard spending caps.
2. **Storage compatibility and data assurance:** Supabase Storage and R2 do
   not support the signed SSE upload header used by the current client. No
   compatible hosted storage path, private bucket policy, content inspection,
   or tested object recovery is established.
3. **No production deployment foundation:** AWS network, IAM, secrets,
   compute, managed data services, image publishing, and deployment automation
   are unimplemented. Backend CI exists but does not deploy. The architecture
   has no selected Region, costed topology, or validated RTO/RPO.
4. **Incomplete security boundaries:** Tenant isolation relies on application
   checks rather than RLS; production identity/policies are absent; secrets
   are environment-based; Redis/Celery transport security is not configured
   in Compose; and rate limiting fails open when Redis errors. These controls
   need deployment-level enforcement and tests.
5. **Operational visibility gaps:** API logs lack guaranteed structured
   persistence and exception traces; request context is not propagated to
   Celery; worker/Beat, queue, database, and Redis service metrics/alerts are
   missing. Readiness does not check Beat.
6. **Recovery and supply chain:** No restore drill or independent object and
   database backups are evidenced. Hash-locked dependency files are now
   present, but `python:3.12-slim` remains mutable. Backend CI is tracked, but
   no image/dependency scanning, signing, provenance, image publishing, or
   deployment workflow is configured.

## Prioritized future production roadmap

This roadmap is advisory only. Do not begin AWS/provider work unless a
separate budget, payment-method, and provisioning authorization is approved.

1. **P0 — Approve scope and funding:** Decide whether the strict ₹0/no-card
   rule is changing. If not, keep deployment local. If changed, establish a
   funded budget, provider eligibility, cost model, data classification, and
   owner before creating an account resource.
2. **P1 — Close architecture decisions:** Select and test PostgreSQL and
   object-storage services, exact S3-compatible request behavior, Region,
   availability model, network routes/endpoints, and service sizing. Set
   RTO/RPO, retention, data residency, and restore requirements. Include NAT,
   interface endpoint, managed service, log, and data-transfer charges.
3. **P2 — Define and validate security controls:** Implement IaC with private
   data services, restricted security groups, HTTPS, S3 Block Public Access
   and TLS-only policy, narrowly scoped IAM roles, short-lived CI identity,
   and secret storage/rotation. Validate tenant authorization across routes
   and tasks; decide whether to add RLS. Resolve upload content validation
   and encryption-header compatibility.
4. **P3 — Complete the release supply chain:** Dependency locks, backend CI,
   and release/tag/digest documentation are present. Still pin and refresh the
   container base by digest; verify branch and tag protections; add
   image/dependency scanning and artifact provenance; and implement reviewed
   image publishing, deployment, and serialized migration/rollback workflows.
5. **P4 — Prove data safety:** Configure independent encrypted database and
   object backups, retention, least-privilege restore access, and perform
   timed restore/failover drills against the approved RPO/RTO.
6. **P5 — Operationalize telemetry:** Configure structured/redacted logs,
   request-to-task correlation, metrics collection, queue/Beat monitoring,
   dashboards, tested alerts, responders, retention, and service-specific
   runbooks. Cost CloudWatch or any alternative before approval; do not infer
   S3 object auditing from CloudTrail management events.
7. **P6 — Release gate:** Validate migrations, tenant-boundary tests,
   authentication/authorization, load and failure behavior, backup restore,
   secret rotation, alarm delivery, and rollback in an isolated staging
   environment. Require documented sign-off before production traffic.

## Work that can be done locally without cloud spending

If Docker and required tools are already installed and licensed, the
following work does not require AWS or a hosted provider:

- Run existing unit/integration tests with local or in-memory dependencies;
  test migration behavior against a disposable local PostgreSQL database.
- Use the Compose CLI health/log/status checks documented in
  [module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md)
  with synthetic data on a trusted machine. Do not mistake a local health
  status for backup, alerting, or production availability.
- Exercise database export/restore on disposable local volumes; use mocked S3
  clients for presigning/error-path tests. The repository does not include a
  local S3 service, so this does not validate provider compatibility.
- Prepare no-cost code/configuration improvements in a separate authorized
  change: loopback-only local port binding, bounded local log rotation,
  structured logging and exception correlation, worker/Beat health signals,
  dependency locking, and offline deployment/IaC review.
- Continue reviewing official provider terms and cost models without creating
  accounts, adding payment methods, enabling billing, or sending real data.

## AWS claim verification

The AWS-specific claims in this review were checked against official AWS
documentation current on the review date:

- Network costs and private access: [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html),
  [interface VPC endpoint pricing](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html),
  [S3 gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html),
  and [Systems Manager VPC endpoints](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-create-vpc.html).
- Access control and storage: [IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html),
  [S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html),
  and [S3 TLS enforcement](https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingEncryptionInTransit.html).
- Audit and observability: [CloudTrail event history](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events.html),
  [CloudTrail data-event defaults and charges](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/logging-data-events-with-cloudtrail.html),
  [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/),
  [CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html),
  [RDS metrics](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/monitoring-cloudwatch.html),
  and [ElastiCache metrics](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CloudWatchMetrics.html).
- Secret costs: [AWS Secrets Manager pricing](https://aws.amazon.com/secrets-manager/pricing/).

Provider plan and quota claims are summarized in
[module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md);
account-specific eligibility and live provider behavior remain unverified.

## Review limitations

This is a repository and CI review, not a penetration test, formal threat
model, live AWS account audit, provider acceptance test, or runtime deployment
test. The
[GitHub Actions run](https://github.com/Ameya280605/NOVIQ/actions/runs/47505055781)
completed successfully on commit `65cc2f03e7e12115bd3371eac0f65522c6937cf6`;
both jobs passed, including hash-locked dependency installation, PostgreSQL
migration integration, backend tests, Ruff, mypy, Docker build, and OCI
version/revision label checks. The release-tag step was skipped on that branch
push. The hosted run predates the current uncommitted changes; no PR-triggered
or release-tag run has verified this revision.

Locally, both `python -m pytest backend/tests -q` and standard
`python -m pytest -q` passed with 202 tests, 1 skipped (the PostgreSQL
migration test, because its dedicated database URL was not configured), and
13 subtests. The moved [test_relationship.py](../backend/tests/test_relationship.py)
uses in-memory SQLite; it also passed with an intentionally unreachable
`DATABASE_URL`, confirming it does not use the application database.
Previously, `backend/test_relationship.py` inserted fixed-email users through
`SessionLocal` at import time; that script has been removed from the root test
path. Ruff, mypy, YAML/embedded workflow Python parsing, hash-locked runtime
and development installs, and `git diff --check` passed locally.

The local Docker CLI could not connect to its daemon, so the current worktree
was not built locally; the hosted build/label verification above is for the
unchanged Dockerfile and workflow at the preceding commit. No local Compose
stack, backup/restore, provider integration, or production deployment was
performed. Only a test file and documentation changed; no infrastructure was
changed.
