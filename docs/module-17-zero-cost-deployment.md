# Module 17: Strict ₹0 Hosted Deployment Audit

## Scope

This is a provider audit for a non-production student/demo deployment.
Official provider documentation was checked on 2026-12-03; plan terms and
account-specific requirements can change. This is not the production AWS architecture in
[module-17-aws-architecture.md](./module-17-aws-architecture.md), does not
change the NOVIQ application, and does not establish a provider combination
that can run the complete NOVIQ stack continuously for ₹0 without a payment
card. No verified provider currently supports the complete stack under those
strict no-card, no-billing rules. No provider was provisioned or live-tested.

Provider plans, free allowances, eligibility, service availability, usage
metering, and terms change. Verify current official plan documentation and
account-specific limits immediately before deployment. No pricing or free-tier
guarantee is asserted here. If any required component needs a paid plan or
creates billable usage, stop rather than upgrading.

For every provider, verify whether a payment card or other payment method is
required, whether a trial converts automatically, whether automatic upgrades
are enabled, and whether exceeding any allowance is billed, throttled, or
stopped. Disable automatic upgrades and billable overages where possible.
Notifications and budget alerts are not hard spending caps. If the payment
requirements or overage outcome cannot be established, do not deploy.

## Provider audit outcome

| Provider | Audit status | Conditions and limitations |
| --- | --- | --- |
| Neon | Conditional candidate for PostgreSQL only. | Neon documents a Free plan with no credit card and no billed overages: 1 GB per project, 100 CU-hours/month, 5 GB public transfer, scale-to-zero after 5 minutes, and compute suspension when monthly compute or transfer limits are reached. It provides a 6-hour instant-restore history and one manual snapshot, not an independent off-site backup. Verify migration/recovery procedures and the connection configuration below. [Plan limits](https://neon.com/faqs/free-plan-limits-and-quotas), [free plan](https://neon.com/faqs/managed-postgres-databases-free-tier). |
| Supabase | Conditional candidate for PostgreSQL only; not a viable document-storage endpoint for the current client. | Free-plan limits include 500 MB database size per project; projects with low activity may pause after 7 days. Free projects have no downloadable managed backups; Supabase recommends user-managed exports. Public docs reviewed here do not conclusively establish the account's card requirement or all over-limit outcomes, so verify both before considering even a database-only deployment. [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [backups](https://supabase.com/docs/guides/platform/backups). |
| Upstash | Conditional candidate for Redis only. | Its Free Redis tier is documented as $0 with no credit card, 250 MB, 500K commands/month, and 10 GB/month bandwidth. Exceeding the free command limit requires a paid upgrade; with no payment method, do not assume commands continue to succeed. Verify Celery workload behavior at the limits. [Pricing and billing](https://upstash.com/docs/redis/overall/billing), [limit behavior](https://upstash.com/docs/redis/troubleshooting/max_requests_limit). |
| GitHub Container Registry (GHCR) | Conditional candidate for container images only. | GitHub currently documents Container registry image storage and bandwidth as free. Other private GitHub Packages usage has plan quotas; without a valid payment method, usage is blocked at quota, while paid overages are possible with a payment method. Confirm the package type and current policy; keep packages private and restrict credentials. [GitHub Packages billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages). |
| Render | Rejected for the complete NOVIQ stack. | The documented Free service types exclude background workers; free web services sleep after 15 minutes idle and use a shared monthly instance-hour allowance. Free Postgres expires after 30 days and has no backups. Over-limit bandwidth/build usage can be billed if a payment method exists, or services/builds can be suspended without one. These limits do not support the required always-available API, worker, Beat, and recoverable database combination. [Free services](https://render.com/docs/free), [background workers](https://render.com/docs/background-workers). |
| Cloudflare R2 | Rejected under strict no-card/no-billing rules and incompatible with the current upload request. | R2 requires an account subscription checkout; Cloudflare requires a primary payment method to purchase products. Its free allowance is monthly and usage above it is billable. Its S3 API also marks the app's `x-amz-server-side-encryption` header unsupported for `PutObject`. [Getting started](https://developers.cloudflare.com/r2/get-started/), [billing profile](https://developers.cloudflare.com/billing/get-started/create-billing-profile/), [pricing](https://developers.cloudflare.com/r2/pricing/), [S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/). |
| Northflank | Rejected for the strict no-card requirement. | Northflank says all users must add a payment method before creating resources, regardless of plan. [Pricing and billing](https://northflank.com/docs/v1/application/billing/pricing-on-northflank). |
| Back4app | Rejected for the temporary-account deployment path audited. | Back4app documents that the no-account-connected MCP flow creates a temporary account lasting 24 hours, limited to one app on the Free plan and buildpack deployment. This does not establish suitability of its separately managed account plans. [MCP deployment flow](https://www.back4app.com/docs/mcp-server). |

These conditional candidates cover only individual components; combining them
does not make the complete NOVIQ stack verified or deployable within the
strict budget. NOVIQ requires API hosting, a Celery worker, Celery Beat,
PostgreSQL, Redis, and document storage. No hosted combination has been
verified to provide all of these without a card, billing exposure, or a
required unsupported API behavior.

## PostgreSQL, Alembic, tenancy, and recovery

The repository currently creates its SQLAlchemy engine with
`create_engine(DATABASE_URL)` in `backend/app/database.py`. It does not set
TLS options or stale-connection checks in code; require TLS in the provider DSN
and test the selected network path. The dependency range allows SQLAlchemy 2.x
and installs psycopg 3. Alembic reads the same `DATABASE_URL` in
`alembic/env.py` and uses `NullPool`, which suits a one-off migration process,
but the app and migration cannot currently select separate URLs.

- **Neon:** Its official SQLAlchemy guide documents SQLAlchemy, psycopg 3, and
  Alembic. It recommends a pooled URL for the application and a direct,
  unpooled URL for Alembic migrations; its example also configures stale
  connection checks for scale-to-zero. NOVIQ currently has one shared
  `DATABASE_URL` and no `pool_pre_ping`/`pool_recycle` options. Treat Neon as
  conditional until a compatible connection arrangement and migration run
  are validated. [Neon SQLAlchemy guide](https://neon.com/docs/guides/sqlalchemy).
- **Supabase:** Supabase recommends direct connections for persistent
  backends and migrations; direct connections are IPv6 unless an IPv4 add-on
  is enabled. Its shared session pooler is the IPv4 alternative; transaction
  mode does not support prepared statements. Match the hosting network to
  the DSN and test `alembic upgrade head` before relying on it.
  [Connection methods and limitations](https://supabase.com/docs/guides/database/connecting-to-postgres).

Tenant isolation in this repository is application-enforced: routes use
tenant-scoped authorization and filters, and document relationships include
composite tenant foreign keys. No PostgreSQL row-level-security policies are
defined in the checked migrations/application. Do not expose a privileged
database connection or Supabase Data API directly to clients; managed
PostgreSQL does not automatically provide NOVIQ tenant isolation. Review API
and worker access paths before any hosted use.

Backup and recovery are blockers to treating a free database as durable:
Supabase does not provide downloadable backups on Free, and database backups
do not include Storage objects; Neon Free offers only its documented short
instant-restore history and one manual snapshot. Arrange independent database
and object exports and test restoration before storing anything that must be
kept. Do not rely on provider availability or quotas as a recovery plan.

## S3-compatible storage and request-header compatibility

The current implementation in `backend/app/services/s3_storage.py` creates
AWS Signature Version 4 presigned requests, uses the boto3 credential chain,
and supports `PutObject`, `GetObject`, `HeadObject`, and `DeleteObject`.
Presigned uploads require `Content-Type` and, by default,
`x-amz-server-side-encryption: AES256`; when a KMS key is configured they also
require `x-amz-server-side-encryption-aws-kms-key-id`. The service reads
encryption metadata but its upload verification checks only content type and
size, not the returned encryption value.

Both proposed hosted S3 endpoints have a documented incompatibility with the
signed upload as implemented:

- Supabase Storage marks `x-amz-server-side-encryption` unsupported for
  `PutObject` and `CreateMultipartUpload`.
  [Supabase S3 compatibility](https://supabase.com/docs/guides/storage/s3/compatibility).
- Cloudflare R2 marks both `x-amz-server-side-encryption` and the KMS key
  header unsupported for `PutObject`. R2's documented SSE-C headers are a
  different mechanism and are not what NOVIQ sends.
  [R2 S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/).

Therefore neither endpoint is a drop-in document-storage candidate. Do not
silently remove the signed header or send documents to either service without
an explicitly approved compatible design and end-to-end testing. This is an
API compatibility finding, not a claim about either provider's internal
at-rest encryption.

Use the existing application environment-variable contract where supported:
`DATABASE_URL`, `JWT_SECRET_KEY`, `REDIS_URL`, `CELERY_BROKER_URL`,
`CELERY_RESULT_BACKEND`, `AWS_REGION`, `S3_BUCKET_NAME`, and
`AWS_S3_ENDPOINT_URL`. The S3 client uses boto3's standard AWS credential
provider chain and emits S3-style presigned requests. Verify provider
credentials, endpoint, signing region, and API compatibility before relying
on document uploads. Never bake these values into an image or commit them.

### Supabase database and migrations

- Use the provider's recommended SSL connection mode and verify certificates
  when the selected connection method supports it. Keep the connection string
  and database password only in the host's secret store.
- Verify the selected direct or pooled DSN, pooler mode, connection limits,
  SQLAlchemy/psycopg behavior, and connection lifecycle under the app's
  `create_engine` usage. Do not assume every pooler mode supports every driver
  feature.
- Run Alembic as a serialized, one-off release step before starting or
  switching API and worker processes. Test `alembic upgrade head` against the
  selected Supabase connection method; use a migration-compatible connection
  (often the direct connection when available) rather than assuming a
  transaction pool supports DDL/migration behavior.

## Celery Worker and Beat considerations

The Compose stack runs the API, one Celery worker, and one Beat scheduler as
separate services. Keep the same process separation in this proposal if the
hosting plan permits it:

- The API handles requests; a Celery worker consumes asynchronous jobs.
- Beat is a singleton scheduler for the periodic project-risk,
  document-recovery, outbox, and subscription-expiry jobs. Running more than
  one Beat process can schedule duplicate jobs.
- Confirm each process type is permitted to run continuously on the selected
  free plan. A sleeping web service does not keep a worker or Beat alive.
- The current Beat configuration writes a local schedule file. Confirm whether
  the host filesystem persists across restarts/redeploys; a reset schedule may
  cause jobs to be re-enqueued. Do not add a second Beat process as a
  workaround.
- Free compute can sleep, restart, or impose resource limits. Jobs may be
  delayed, interrupted, or retried. Verify task idempotency and recovery
  behavior before using real data. NOVIQ readiness expects PostgreSQL, Redis,
  and a responding Celery worker, so readiness may remain unavailable if a
  provider sleeps a dependency or worker.

If the free plan cannot host the API, worker, and one Beat process reliably,
record that as a limitation and defer deployment or use only a local Compose
demo. Do not combine processes in a way that masks liveness or silently omits
scheduled work.

## Local Docker Compose fallback

When no provider combination satisfies the strict ₹0/no-card/no-billing
requirements, use the existing [Docker Compose configuration](../compose.yaml)
for a local demo instead of provisioning cloud services. It runs the API,
worker, Beat, PostgreSQL, Redis, and a one-shot Alembic migration locally.
Compose's named PostgreSQL and Redis volumes persist across container
recreation, but are not backups and do not protect against local disk loss.
Make independent local exports and test restoration; no cloud backup or
infrastructure is implied.

## Local monitoring without additional services

The existing Compose stack provides only basic health checks, process logs,
and in-process HTTP metrics; it has no persistent monitoring database,
dashboard, or alerting destination. The manual checks below do not provide
automated monitoring or paging.

Use the already-installed Docker CLI to inspect local status and live resource
use without adding a hosted service:

```text
docker compose ps
docker compose logs --follow --since 15m --timestamps api postgres redis worker beat
docker stats
```

`docker compose ps` reports the configured health checks: PostgreSQL uses
`pg_isready`, Redis uses `PING`, and the API checks `/health/live`. The API
check is liveness only, not readiness. Worker and Beat have no Compose health
checks; a running status does not prove that a worker is consuming jobs or
that Beat is scheduling them. From the local host, probe
`/health/live`, `/health/ready`, `/health/redis`, and `/health/worker`;
`/health/ready` checks PostgreSQL, Redis, and a Celery worker, but not Beat.
Use `/metrics` for the current Prometheus text-format HTTP request/error/
latency metrics. They are held in process memory, reset on restart, and do
not cover database, Redis, queue, task, Beat, or host measurements.

For a manual incident check, note the response `X-Request-ID`, inspect
`docker compose ps`, and review the recent logs for the affected service.
Check migration completion, database/Redis health, worker activity, and
whether expected periodic work appears in Beat/worker logs. Preserve the
named volumes and make an export before any recovery action that could alter
data. Logs and `docker stats` are not durable monitoring or alerting; the
Compose file does not configure log retention or rotation. Docker documents
that its default `json-file` logging driver does not rotate by default, so
check the host's configured logging driver and disk space. The API port is
published as `8000:8000`; do not expose this local demo to an untrusted
network.

References: Docker [`compose ps`](https://docs.docker.com/reference/cli/docker/compose/ps/),
[`compose logs`](https://docs.docker.com/reference/cli/docker/compose/logs/),
[`docker stats`](https://docs.docker.com/reference/cli/docker/container/stats/),
and [logging-driver configuration](https://docs.docker.com/engine/logging/configure/).

## Independent health checks

Check each dependency and process independently; an API readiness result alone
does not identify which component is unavailable:

- **API:** Probe `GET /health/live` for process liveness and
  `GET /health/ready` for application readiness. The current readiness check
  covers PostgreSQL, Redis, and Celery worker availability.
- **Database:** From a trusted backend/operations check, establish an SSL
  connection using the configured DSN and execute a lightweight `SELECT 1`.
  Confirm migrations completed successfully separately.
- **Redis:** Check TLS/authenticated connectivity and a `PING` from the
  application network. Do not expose Redis publicly just to enable probing.
- **Celery worker:** Use a broker-compatible worker ping or equivalent
  process/queue check, and confirm the worker can consume a harmless test job.
- **Celery Beat:** Check the Beat process is running and inspect scheduler
  logs/heartbeat or verify that an expected periodic task is enqueued. Beat is
  a scheduler, not a worker, so a worker ping does not establish Beat health.

Confirm these probes are supported by the selected free plans, do not consume
significant quotas, and do not keep an otherwise-sleeping service awake in a
way that triggers billing.

## Student/demo safety boundary

- Use synthetic/demo records only; do not upload sensitive, personal, customer,
  or production documents.
- Keep database, Redis, storage, and registry credentials in provider-managed
  secrets. Use separate, least-privilege credentials and rotate them after
  accidental exposure.
- Restrict the database to backend use and use TLS. Do not use a hosted S3
  endpoint for document delivery until its request-header compatibility has
  been verified against the current short-lived presigned URL flow.
- Apply provider-appropriate health checks and inspect usage dashboards
  frequently. Free quotas and their counters are provider-specific.
- Do not assume provider backups, durability, uptime, or support are included
  at no cost. Export any data needed before a service pauses or is removed.

## Verification gates

Before any future deployment, verify account-specific card and payment-method
requirements, billing activation, quota-exhaustion behavior, TLS and network
connectivity, API/worker/Beat availability, PostgreSQL connection and Alembic
compatibility, tenant enforcement, independent database and object recovery,
Upstash limits and Celery behavior, all S3 operations and signed headers,
GHCR access/limits, and service health checks. Do not proceed unless every
required component is verified to meet the strict ₹0/no-card/no-billing rules.
