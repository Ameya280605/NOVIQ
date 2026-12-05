# Module 17: Security Mapping

This mapping connects NOVIQ's current service boundaries to the proposed
production AWS and student/demo deployment targets. Provider-specific controls
must be verified during deployment; this document does not provision them.
“Existing code” describes controls visible in the repository; “Deployment
requirement” describes controls that must be configured or verified outside
the application.

| Security area | NOVIQ behavior and required deployment controls |
| --- | --- |
| HTTPS and network edge | **Existing code:** FastAPI does not configure TLS termination or security headers. Compose publishes the API as `8000:8000` (Docker publishes an unspecified host address to all host interfaces); PostgreSQL and Redis have no host-published ports. `/metrics`, `/health/ready`, `/health/redis`, and `/health/worker` are unauthenticated; hiding `/metrics` from OpenAPI is not access control. **Deployment requirement:** Use a TLS listener with a current security policy and redirect HTTP to HTTPS; allow public ingress only to the edge, and restrict app/data ports to their caller security groups. Block public object-storage access and require TLS. Restrict metrics and dependency health checks to trusted monitoring. Keep local Compose on a trusted host and bind its published API port to loopback if it must not be reachable from the LAN. Sources: [ALB HTTPS listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-https-listener.html), [S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html), [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/). |
| Secrets | **Existing code:** Runtime configuration is read from environment variables. `.env` is ignored by Git and Docker build context, and `.env.example` contains placeholders; the Dockerfile copies only the application and migration files. Compose passes `.env` to the migration, API, worker, and Beat containers, so all of those processes receive its configured values. `JWT_SECRET_KEY` is checked at startup for length and character diversity, not generated or entropy-tested by the app. **Deployment requirement:** Generate secrets with a CSPRNG and inject only the values each process needs. Never put runtime credentials in images, build arguments, source, logs, or CI output. Use an approved provider secret store only when its card and billing conditions satisfy the deployment rules; the AWS Secrets Manager design below is production-only and paid. |
| Database | **Existing code:** SQLAlchemy obtains its connection from `DATABASE_URL` using `create_engine`; the engine does not set TLS or stale-connection options in code. Alembic reads the same URL and uses `NullPool` for the one-off migration connection. No PostgreSQL RLS policies are defined in the checked migrations/application. **Deployment requirement:** Require TLS in the connection configuration, use private networking/access controls, keep credentials server-side, apply least privilege, protect backups, and verify restore procedures. Confirm provider connection/pooler compatibility and run migrations as a controlled release step. Free-provider compatibility and recovery blockers are documented in [module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md). |
| Object storage | **Existing code:** boto3 uses SigV4 and its standard credential chain; NOVIQ generates opaque `documents/<uuid>` keys and short-lived presigned PUT/GET URLs (TTL 1–900 seconds; default 300). The PUT requires `Content-Type` and `x-amz-server-side-encryption` (`AES256` by default, or KMS headers when configured). The API checks tenant/project/document access before signing, but the key itself is not tenant-prefixed and the URL is a bearer capability until expiry. Upload completion checks stored size and content type, not the returned encryption metadata or file bytes. **Deployment requirement:** On AWS, use a workload role rather than static access keys; scope object actions to the required bucket/prefix, block public access, require HTTPS, and verify exact signed-header behavior. Supabase Storage and Cloudflare R2 do not support the current SSE upload header; see [the provider audit](./module-17-zero-cost-deployment.md). |
| JWT and authorization | **Existing code:** Login creates HS256 bearer tokens with a one-hour expiry and `sub`, `tenant_id`, and `role` claims. Protected role checks re-query the user and verify the database tenant and current role. Startup checks `JWT_SECRET_KEY` for length and character diversity, not cryptographic randomness. The checked token code does not set or validate issuer/audience claims or implement key rollover/revocation. **Deployment requirement:** Generate a high-entropy secret, use TLS, keep it out of clients/logs, and share it only with processes that validate/sign tokens. Replacing the current key invalidates outstanding tokens, so plan a coordinated restart and reauthentication. Never trust a client-supplied tenant ID as authorization. |
| Tenant isolation | **Existing code:** Tenant IDs are present in the schema; document relationships include composite tenant foreign keys, and document API paths use tenant-scoped project/document checks before upload, download, and deletion. The checked schema/migrations do not define RLS policies, so isolation is application-enforced rather than database-policy-enforced. This is not a claim that every route or background path has been exhaustively audited. **Deployment requirement:** Verify tenant predicates and authorization in every API, worker, storage, audit, and background-task path. For uploads, downloads, deletion, queue payloads, and admin actions, confirm the referenced resource belongs to the tenant. Retain cross-tenant authorization tests. Do not expose a privileged database connection or assume provider-level RLS exists or replaces application authorization. |
| Redis and Celery | **Existing code:** Redis credentials/configuration are environment-based; the client defaults to unauthenticated `redis://localhost`. Compose keeps Redis off host-published ports but does not enable Redis authentication or TLS. Celery uses the broker/result URLs from the environment, accepts and emits JSON only, and has no explicit TLS configuration. Rate limiting fails open on Redis errors. **Deployment requirement:** Keep the broker private, require TLS and authenticated least-privilege access where supported, and treat broker access as permission to enqueue tasks/read results. Do not accept pickle. Test limit and outage behavior; add edge rate limits because the current middleware fails open. |
| IAM and AWS Secrets Manager | **Existing code:** boto3 uses the standard credential chain; no AWS IAM policy, role, or Secrets Manager integration is defined in application code. The AWS architecture proposes EC2 instance roles and per-secret access but is not deployed. **Deployment requirement:** Use temporary role credentials, not long-lived IAM user keys. Separate runtime, migration, CI/deployment, rotation, and human-operator roles. Limit each role to the specific S3 bucket/prefix, secret ARNs, KMS key, log group, or deployment action it needs; avoid wildcard secret reads and broad `iam:PassRole`. Give runtime roles `GetSecretValue` only for their named secret ARNs, with `kms:Decrypt` only when a customer-managed key requires it. Sources: [IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html), [Secrets Manager access policies](https://docs.aws.amazon.com/secretsmanager/latest/userguide/auth-and-access_iam-policies.html). |
| Container and GitHub Actions | **Existing code:** The Dockerfile runs as non-root `appuser`, uses a slim Python image, sets OCI version/revision labels from build arguments, and does not copy `.env`; `.dockerignore` excludes `.env`, `.env.*`, `.git`, `.github`, and virtual environments. `python:3.12-slim` remains a mutable tag. `requirements.txt` is still the range input, while `requirements.lock` and `requirements-dev.lock` provide hash-locked installs; Docker installs the runtime lock. A tracked backend CI workflow runs tests, Ruff, and mypy on PRs and pushes to `main`; its build-only container job validates the hash-locked Docker build and OCI labels, and tag runs check annotated SemVer tags against the source SHA. It has `contents: read` and no secrets; it does not publish or deploy images. Its actions use major-version tags rather than verified full commit SHAs. **Deployment requirement:** Pin and regularly refresh the base image; scan and attest reviewed images. Keep least-privilege permissions, pin third-party actions to verified full commit SHAs, protect deployment environments, avoid exposing secrets to untrusted pull-request code, and prefer narrowly scoped OIDC over long-lived AWS keys for any separately approved AWS workflow. Do not pass runtime/build secrets via `ARG` or persistent `ENV`; use BuildKit secret mounts if a build-time secret is unavoidable. Sources: [Docker build practices](https://docs.docker.com/build/building/best-practices/), [Docker build secrets](https://docs.docker.com/build/building/secrets/), [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use), [GitHub OIDC for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). |
| Logging and audit | **Existing code:** Middleware accepts a safe `X-Request-ID` or generates a UUID, returns it in the response, and attaches request metadata (method, raw path, status, duration, outcome, and authenticated tenant/user IDs when available) as Python `LogRecord` extras. It does not add request bodies or authorization headers. Tests verify the record fields, but the repository does not configure a formatter/exporter that proves those extras reach a persistent sink. The middleware logs HTTP outcomes at INFO; its generic 500 path does not include exception text or a traceback. Its helper suppresses logger failures, so there is no fallback if logging fails. Request IDs are not propagated into Celery tasks. Some application flows write audit records. **Deployment requirement:** Configure a structured formatter and durable, access-controlled collection for API, worker, Beat, migration, database, and infrastructure logs. Preserve request/task correlation, capture useful exception traces without secrets, redact tokens and presigned URLs, and review raw path and tenant/user fields for sensitive identifiers. |
| Health, metrics, and monitoring | **Existing code:** `/health/live` is process liveness. `/health/ready` checks PostgreSQL (`SELECT 1`), Redis (`PING`), and a responding Celery worker; `/health/redis` and `/health/worker` provide separate checks. These routes are unauthenticated and failures return a generic unavailable response. `/metrics` exposes Prometheus text-format HTTP request counts, responses with status `>=400`, and latency histograms, but stores them in process memory; values reset on restart and are not aggregated across processes. It exposes no database, Redis, queue-depth, task-latency, Beat, or host metrics. Compose checks PostgreSQL with `pg_isready`, Redis with `PING`, and the API with `/health/live`; worker and Beat have no Compose health checks. **Deployment requirement:** Protect probes and metrics from public access; add external collection, persistence, alerting, and service-specific signals. Monitor queue age/depth, task failures/retries, and Beat scheduling separately from worker ping. |
| Alerting and operations | **Existing code:** No alert rules, notification destination, or monitoring retention policy is configured. The credential-rotation guidance below is documentation, but service-alert owners, escalation schedules, and telemetry-specific runbooks are not defined. **Deployment requirement:** Assign an owner and severity to each actionable alert, test the full notification path, define acknowledgement/escalation and safe recovery steps, and keep service-specific runbooks. On AWS, CloudWatch is a future option only; use SSM Session Manager rather than public SSH. On student providers, restrict dashboards and registry packages, enable account protections, and monitor quotas without assuming alerts prevent billing. |

## Credential rotation and incident response

**Existing:** The repository validates the JWT secret at startup and logs
request IDs and limited request metadata, but it does not implement credential
rotation, key rollover, or a complete incident-response procedure. The one-hour
JWT expiry is not a substitute for revoking a compromised signing key.

**Future requirement:** Keep a per-credential inventory and owner, and rehearse
the following response without recording secret values in tickets or logs:

1. Contain the exposure: stop affected deployments, restrict public access if
   necessary, preserve relevant audit/build logs, and identify which
   credentials and data may be affected.
2. Revoke and replace the specific exposed credential at its source. For a
   suspected compromise, rotate related credentials that shared access or
   were exposed in the same environment: JWT, database, Redis/Celery,
   object-storage, GitHub, and AWS credentials as applicable.
3. Coordinate deployment: update the secret store, restart every consumer,
   verify access with the replacement, then revoke the old credential.
   Replacing `JWT_SECRET_KEY` invalidates existing tokens; require users to
   authenticate again. Do not flush Redis as a shortcut because it may delete
   queued work or rate-limit state.
4. Review GitHub workflow/package activity and provider access logs. AWS
   CloudTrail Event history provides 90 days of management events by default,
   but not S3 object-level data events. Trails and event data stores do not
   log data events by default; enabling them adds charges. Do not infer that
   object access was logged unless data events were configured
   ([CloudTrail event history](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events.html),
   [data events and pricing](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/logging-data-events-with-cloudtrail.html)).
   Check that old credentials fail, assess any data access or changes, and
   document the timeline and remediation.
5. Under the strict ₹0/no-card/no-billing boundary, do not create paid
   response infrastructure or enable a billed service. If safe containment
   requires a service outside that boundary, stop and obtain separate
   authorization before provisioning.

AWS Secrets Manager supports managed or Lambda-based rotation, but its service
is metered by secrets stored and API calls; rotation can also use Lambda. This
is a future production control, not an approved zero-cost deployment
dependency. See [Secrets Manager rotation](https://docs.aws.amazon.com/secretsmanager/latest/userguide/rotating-secrets.html)
and [pricing](https://aws.amazon.com/secrets-manager/pricing/).

## Operational checks

- Confirm HTTPS and certificate renewal at both application and storage
  boundaries, including presigned URL behavior.
- Generate `JWT_SECRET_KEY` with a CSPRNG, keep it out of source control, and
  verify the configured value passes startup validation.
- Confirm bucket public-access blocking, TLS-only access, default encryption,
  and least-privilege permissions. Test that a declared upload size above the
  configured limit is rejected; separately test actual oversized uploads and
  document the transfer-time limit, since completion metadata checks happen
  after upload. Verify that disallowed MIME declarations are rejected and do
  not treat MIME metadata as proof of file content. Verify the provider
  supports the exact signed `Content-Type` and SSE headers; the current
  Supabase Storage and Cloudflare R2 S3 APIs do not support NOVIQ's
  `x-amz-server-side-encryption` upload header.
- Confirm database and Redis connections use TLS where supported and that
  secrets are not present in build logs or process diagnostics. Simulate a
  Redis outage and confirm the documented fail-open rate-limit behavior and
  any compensating edge controls.
- Test authorized and cross-tenant denied access for API routes, document
  presign flows, and asynchronous tasks.
- Verify log retention, access, request correlation, and redaction using
  representative failures before enabling production traffic.
- Confirm emergency credential rotation and recovery procedures without
  placing credentials in this repository.
- Restrict `/metrics` and dependency health endpoints to trusted monitoring;
  verify the local Compose API port is not exposed to an untrusted network.
- Review the deployment and runtime roles separately. Confirm secret access is
  limited to exact ARNs, S3 actions to the required prefix, and no static AWS
  access keys are embedded in images or GitHub secrets.
