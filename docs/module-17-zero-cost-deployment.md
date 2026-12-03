# Module 17: Proposed Zero-Cost Student Deployment

## Scope

This is a provider audit for a non-production student/demo deployment. It is
not the production AWS architecture in
[module-17-aws-architecture.md](./module-17-aws-architecture.md), does not
change the NOVIQ application, and does not establish a provider combination
that can run the complete NOVIQ stack continuously for ₹0 without a payment
card. No verified provider currently supports the complete stack under those
strict rules.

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
| Supabase | Conditional candidate for PostgreSQL. | Verify payment-card requirements, no-cost eligibility and limits, pause/compute behavior, SSL, connection limits, SQLAlchemy/psycopg compatibility, and Alembic migrations with the chosen direct or pooled DSN. Supabase Storage is not a drop-in fit for NOVIQ's current S3 upload request; see the encryption-header limitation below. |
| Upstash | Conditional candidate for Redis. | Verify payment-card requirements, no-cost eligibility and limits, TLS/protocol settings, connection limits, persistence/eviction, quota-exhaustion behavior, and Celery compatibility. |
| GitHub Container Registry (GHCR) | Conditional candidate for container images. | Verify account/package eligibility, payment requirements, storage and transfer limits, permissions, retention, and any applicable charges or terms. Keep private images private and use host-managed secrets for registry credentials. |
| Northflank | Rejected for the strict no-card requirement. | The audited signup/deployment flow requires a payment method. Do not proceed under the strict ₹0/no-card rule. Re-check only if the provider changes that requirement. |
| Back4app | Rejected for this deployment. | The available deployment uses a temporary URL and has limited resources, so it does not meet the intended deployment needs. |
| Compute and object storage providers not listed above | Unverified; not approved as part of a complete stack. | Do not assume Render, Cloudflare R2, or any other provider satisfies the strict no-card/₹0 conditions without verifying current account-specific requirements, compatibility, and overage behavior. |

These conditional candidates cover only individual components; combining them
does not make the complete NOVIQ stack verified or deployable within the
strict budget. In particular, NOVIQ also needs API hosting, a Celery worker,
Celery Beat, PostgreSQL, Redis, and document storage.

### Supabase S3 encryption-header limitation

NOVIQ's current S3 storage request path uses the `AES256`
`x-amz-server-side-encryption` header. Supabase's published
[S3 compatibility table](https://supabase.com/docs/guides/storage/s3/compatibility)
marks `x-amz-server-side-encryption` unsupported for `PutObject` and
`CreateMultipartUpload`. Therefore Supabase Storage is not compatible with
that request path as-is; do not assume an upload will succeed or omit the
header silently. Treat Supabase as a conditional database candidate, and do
not use its S3 endpoint for NOVIQ documents unless a compatible, explicitly
validated approach is approved. This API limitation does not make a claim
about Supabase's separate at-rest encryption protections.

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

When no provider combination satisfies the strict ₹0/no-card requirements,
use the existing [Docker Compose configuration](../compose.yaml) for a local
demo instead of provisioning cloud services. This keeps the API, worker, Beat,
database, and Redis on the local development setup and avoids representing an
unverified hosted stack as zero-cost.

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
- Restrict the database to backend use and use TLS. Make the R2 bucket private;
  document delivery should use the existing short-lived presigned URL flow.
- Apply provider-appropriate health checks and inspect usage dashboards
  frequently. Free quotas and their counters are provider-specific.
- Do not assume provider backups, durability, uptime, or support are included
  at no cost. Export any data needed before a service pauses or is removed.

## Verification gates

Before any future deployment, verify plan eligibility, account-specific
usage and payment-card requirements, trial conversion, automatic upgrades and
overage settings, region/network compatibility, TLS and connection strings,
compute availability for separate API/worker/Beat processes, Supabase SSL,
connection pooling, SQLAlchemy/psycopg and Alembic compatibility, database
access and backups, Upstash limits and Celery compatibility, document-storage
S3 request/header compatibility, GHCR image limits/authentication, and
separate API, database, Redis, worker, and Beat health checks. Do not proceed
unless the complete stack is verified to meet the strict ₹0/no-card rules and
no required service has uncertain billable overage behavior.
