# Module 17: Production AWS Architecture

## Scope and separation

This document describes a proposed production deployment target for NOVIQ. It
preserves the requested Phase 1 network shape: one VPC across two Availability
Zones, public load-balancer subnets, private application subnets, and isolated
private data subnets. This is separate from the proposed zero-cost student
deployment in [module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md).

This is an architecture description only. It does not create AWS resources,
select a region, or imply that any AWS account or budget is available.

## Network and request path

- **VPC and subnets:** Use a dedicated VPC with non-overlapping CIDRs in two
  Availability Zones. Place the internet-facing Application Load Balancer (ALB)
  in one public subnet per AZ. Place application EC2 instances in private
  application subnets and RDS/Redis in private data subnets. Do not assign
  public IPs to application or data instances.
- **Ingress:** Route public HTTPS traffic through the ALB. ACM provides and
  renews the ALB certificate. Configure an HTTPS listener with an approved
  TLS security policy and redirect HTTP to HTTPS. Permit only intended public
  listener ports at the ALB; security groups allow application traffic from
  the ALB security group, not from arbitrary internet sources. See the AWS
  [ALB HTTPS listener](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-https-listener.html)
  guidance.
- **Egress:** Private application subnets need controlled outbound connectivity
  for required external services and image/patch retrieval. A NAT Gateway per
  AZ is the resilient pattern, but each NAT gateway is charged hourly and per
  GB processed. Interface VPC endpoints are charged per endpoint-AZ-hour and
  per GB processed; the S3 gateway endpoint has no additional endpoint
  charge. Other service and data-transfer charges still apply. Evaluate VPC
  endpoints for S3, ECR, CloudWatch Logs, Secrets Manager, and Systems
  Manager, verifying the required service endpoints, policies, and regional
  support (including Systems Manager messaging endpoints). Sources: [NAT
  gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html),
  [interface endpoint pricing](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html),
  [S3 gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html),
  [Systems Manager VPC endpoints](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-create-vpc.html).
- **Administration:** Keep instances private and use Systems Manager (SSM)
  Session Manager and Run Command instead of opening SSH to the internet.
  Provide the required SSM connectivity through endpoints or the approved
  egress path.
- **Data boundaries:** RDS and Redis accept connections only from the
  application security group on their required ports. Keep the database
  non-public and use private subnet groups spanning both AZs. Configure S3
  Block Public Access at account and bucket levels and require TLS for object
  requests; keep objects private and deliver access only through the
  application-authorized presigned URL flow.

## NOVIQ workload and service mapping

| AWS service | Proposed NOVIQ responsibility |
| --- | --- |
| VPC, subnets, route tables, Internet Gateway, NAT Gateways, security groups | Isolated two-AZ network; public ingress only at the ALB; controlled private workload and data connectivity. |
| Application Load Balancer (ALB) | HTTPS termination and health-checked routing to the FastAPI API instances. |
| EC2 | Run the existing Uvicorn/FastAPI container, Celery workers, and one Celery Beat scheduler. Keep API and worker capacity separately scalable where operationally justified. |
| Auto Scaling Groups (ASG) | Use an API ASG across both AZs and, if worker scaling is needed, a separate Celery worker ASG. Scale API instances independently from worker instances. Any minimum capacity, scaling policy, and deployment strategy require sizing and cost approval. |
| Amazon RDS for PostgreSQL | NOVIQ relational data, including tenant, user, project, task, document metadata, subscription, notification, outbox, and audit records. Use private networking, encryption, backups, and a Multi-AZ configuration appropriate to the recovery objective. |
| ElastiCache for Redis | Redis service for Celery broker/result backend, rate-limit state, and project-risk caching. Keep it private and configure authentication/TLS and availability according to the selected Redis mode. |
| Amazon S3 | Private document-object storage. The existing storage service uses generated `documents/<uuid>` keys, short-lived presigned upload/download URLs, and server-side encryption; block public access and require TLS. Restrict the runtime role to only the required object operations on the NOVIQ `documents/*` prefix. |
| IAM | Use temporary credentials from EC2 instance-profile roles. Separate runtime, migration, CI/deployment, rotation, and human-operator access. Scope each role's actions and resources narrowly; avoid long-lived AWS access keys, wildcard secret reads, and broad `iam:PassRole`. |
| Amazon ECR | Private container image registry for built NOVIQ images. Pin deployments to reviewed image digests and restrict push/pull permissions. |
| ACM | TLS certificate for the ALB HTTPS listener and configured NOVIQ hostname. DNS validation and hostname ownership are deployment prerequisites. |
| AWS Secrets Manager | Store database, Redis, and `JWT_SECRET_KEY` secrets. Give each workload role `secretsmanager:GetSecretValue` only for the exact secret ARNs it needs; grant `kms:Decrypt` only if a customer-managed KMS key requires it. Keep secret creation/rotation permissions separate from runtime read permissions. Decide and test rotation before enabling it. This service is metered and is not part of the strict ₹0 student/demo deployment. |
| Amazon CloudWatch | Future production destination for application, worker, Beat, migration, and host telemetry. No agent, log groups, metrics integration, retention, dashboard, or alarm is configured by this repository. Do not send secrets, authorization headers, request bodies, or presigned URLs to logs; see the monitoring plan below. |
| AWS Systems Manager (SSM) | Private instance inventory, Session Manager, patch/command operations, and deployment support without public SSH ingress. |

## NOVIQ process layout and deployment notes

1. Build the existing container and publish it to ECR using a controlled CI
   identity. A backend GitHub Actions workflow is tracked, but it runs tests,
   Ruff, and mypy only; it does not build/publish images or deploy to AWS. For
   any separately approved AWS workflow, prefer GitHub OIDC over long-lived
   AWS keys, restrict the role trust to the exact repository and branch or
   protected environment, grant minimum per-job `GITHUB_TOKEN` permissions,
   and pin third-party actions to verified full commit SHAs. Do not put
   runtime secrets in the image or build arguments. See GitHub's
   [Actions hardening](https://docs.github.com/en/actions/reference/security/secure-use)
   and [OIDC for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
   guidance.
2. Run Alembic migrations as a controlled, one-off release task before routing
   traffic to the new application version. Serialize migrations; do not let
   every API or worker replica independently run migrations at startup.
3. Run API instances behind the ALB and use the application's
   `/health/live` endpoint for process health. Use `/health/ready` as an
   operational readiness signal; it checks PostgreSQL, Redis, and worker
   availability.
4. Run Celery workers separately from API instances so queue capacity can be
   scaled without coupling it to web traffic. Run exactly one Beat scheduler
   for the configured periodic jobs unless a tested leader-election or
   distributed scheduler design is introduced. Multiple Beat schedulers can
   enqueue duplicate periodic work.
5. Ensure task handlers and deployment/retry procedures tolerate redelivery.
   The existing Celery configuration enables late acknowledgement and
   requeue-on-worker-loss, so tasks may execute more than once.

## Decisions requiring verification

Before any implementation, verify the AWS region and AZ availability, CIDR
plan, instance sizing, RDS and Redis engine/version and availability modes,
backup/restore objectives, data residency, TLS policy, secret rotation, S3
encryption/key policy, endpoint/NAT design, log retention, scaling thresholds,
deployment/rollback mechanism, and a funded production budget. Production AWS
resources are not assumed to be free.

## IAM and secret boundaries (future production only)

The following are design requirements, not existing AWS policies or
authorization to create resources:

- **Human operators:** Use federated, temporary access with MFA for
  privileged actions. Review unused identities and permissions regularly.
- **Runtime role:** Attach a role through the EC2 instance profile. Allow only
  the required S3 object actions on `arn:aws:s3:::<bucket>/documents/*`,
  read only the runtime database/Redis/JWT secret ARNs, and write to the
  designated log groups. Do not grant secret mutation, bucket-wide listing,
  IAM administration, or deployment permissions to the application role.
- **Migration role:** Run a serialized, one-off migration with database access
  and only the secret required for that migration. Do not give the API or
  worker role schema-administration privileges.
- **CI/deployment role:** If GitHub Actions is used, exchange a short-lived
  OIDC token for AWS credentials. Restrict the IAM trust policy by audience
  and exact GitHub repository plus branch/environment subject; scope deploy
  permissions to the approved image registry and target resources. Keep CI
  unable to read runtime secrets unless a deployment step demonstrably needs
  them. See [AWS IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html)
  and [GitHub's AWS OIDC guidance](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws).
- **Secrets and rotation:** Do not store AWS access keys in Secrets Manager
  for an EC2 workload that can use its instance role. For database, Redis,
  and JWT credentials, grant each role read access only to its exact secret.
  Separate rotation permissions and test how each consumer is restarted and
  how stale credentials are revoked. AWS Secrets Manager is billed by secret
  count and API calls, and rotation may invoke Lambda; it is therefore
  excluded from the strict ₹0/no-card/no-billing deployment. See
  [Secrets Manager access policies](https://docs.aws.amazon.com/secretsmanager/latest/userguide/auth-and-access_iam-policies.html),
  [rotation](https://docs.aws.amazon.com/secretsmanager/latest/userguide/rotating-secrets.html),
  and [pricing](https://aws.amazon.com/secrets-manager/pricing/).

CloudTrail Event history is available by default and provides 90 days of
management events per Region at no charge; it is not an ongoing archive and
does not include S3 object-level data events. Trails and event data stores do
not log data events by default, and additional charges apply when enabled.
Plan and review any persistent audit destination and data-event selectors
separately. Sources: [CloudTrail event history](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events.html)
and [CloudTrail data events](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/logging-data-events-with-cloudtrail.html).
This proposal does not provision IAM roles, secrets, logging, or AWS resources.

## Monitoring, alerting, and operational runbooks (future production only)

Nothing in this section is currently provisioned. The repository has no
CloudWatch agent configuration, log groups, metric exporter/scraper, alarm,
notification destination, or on-call/runbook system.

**CloudWatch feasibility and cost:** Amazon RDS sends its standard instance
metrics to CloudWatch by default at one-minute intervals; AWS documents 15
days of availability for those data points. ElastiCache exposes cluster and
node metrics in CloudWatch. These are service-level metrics, not NOVIQ
application, Celery, or Beat telemetry. Collecting EC2/container logs and
host metrics requires a configured CloudWatch agent plus IAM and network
access. NOVIQ's `/metrics` endpoint is not automatically ingested: AWS's
CloudWatch agent supports Prometheus scraping, but requires scrape-target and
agent configuration. The agent's Classic custom metrics are billed as custom
metrics, and its OpenTelemetry metric path is billed by ingestion volume.
CloudWatch pricing varies by Region and feature. Cost drivers include log
ingestion, storage and query scans, custom metrics, and alarms. AWS advertises
some free-tier allowances but also states usage is charged at month end. This
is not a verified no-card/no-billing option, and no free-tier allowance is
treated as a hard ₹0 cap. Review the current
[CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/) and
account-specific terms before any separately approved production use.
Sources: [CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html),
[Prometheus collection](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-Agent-PrometheusEC2.html),
[RDS metrics](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/monitoring-cloudwatch.html),
[ElastiCache metrics](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CloudWatchMetrics.html).

**Signals to cover:** Track ALB target health, request errors and latency;
RDS availability, connections, CPU, and storage; ElastiCache availability,
connections, memory, and evictions; API request errors/latency; and Celery
queue age/depth, task failures/retries, and worker availability. Verify Beat
separately by confirming expected scheduled work is enqueued; a worker ping
does not prove Beat is running. Several application and task signals are not
currently exposed and require an explicitly designed collection path.

**Alerts and runbooks:** Set thresholds tied to user impact, a named responder,
severity, and an escalation path. Test alarm state transitions and the actual
notification destination; an alarm without a working action is not a response
process. Each runbook should include the relevant dashboard/log query,
request/task identifiers, safe containment and rollback steps, data-preserving
recovery checks, communications, and post-incident follow-up. Redact secrets
and presigned URLs from every telemetry path. Estimate the chosen logs,
metrics, query, alarm, and notification usage in the target Region before
separately approving any AWS deployment.
