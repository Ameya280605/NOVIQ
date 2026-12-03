# Module 17: Strict ₹0 Cost Safety

## Hard budget boundary

The permitted budget for the proposed student/demo deployment is **₹0**.
There is no allowance for paid tiers, usage overages, trial conversion, or
incidental spend. The proposed Render + Supabase + Upstash + Cloudflare R2 +
GHCR stack has not been verified to meet the strict no-card/no-billing
boundary. The provider audit in
[module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md)
finds no verified hosted combination for the complete NOVIQ stack. Neon and
Upstash document no-card free components, but they do not supply the complete
stack. Supabase card and quota-exhaustion behavior still require account-level
verification; Cloudflare R2 requires a subscription checkout and a primary
payment method to purchase Cloudflare products.

This budget does not apply to or authorize the production AWS architecture.
AWS production resources are out of scope for this zero-cost proposal and
must not be created under it.

## Prohibited for this deployment

- AWS resources of any kind for this student deployment, including EC2,
  Auto Scaling, ALB, NAT Gateway, RDS, ElastiCache, S3, ECR, ACM, Secrets
  Manager, CloudWatch, or SSM.
- Any paid plan, paid add-on, trial that converts to paid, paid domain, or
  feature that requires billing.
- CloudWatch is not an exception to the AWS exclusion: AWS documents free-tier
  allowances, but pricing is Region- and feature-dependent and usage can be
  billed at month end. No account-specific no-card/no-billing eligibility was
  verified; do not treat a free tier, dashboard, or budget alert as a hard ₹0
  cap. See [official CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/).
- AWS Secrets Manager and metered CloudTrail data-event logging are not
  approved for this deployment. AWS documents Secrets Manager charges by
  secret count and API calls; see its
  [official pricing](https://aws.amazon.com/secrets-manager/pricing/) and
  CloudTrail's [data-event pricing](https://aws.amazon.com/cloudtrail/pricing/).
  See also the future-production boundaries in
  [module-17-aws-architecture.md](./module-17-aws-architecture.md).
- Automatic upgrades, autoscaling beyond confirmed free allowances, paid
  backups, paid persistent disks, premium egress, or increased quota purchases.
- Sending real customer/production data or sensitive documents to a demo stack.

## Preventing accidental charges

1. Check current provider plan pages, account eligibility, billing settings,
   resource limits, inactivity policies, and overage behavior for every
   provider. Record links and the date checked outside secrets; re-check when
   provider terms change.
2. Do not enable a paid tier, add a payment method, or activate billing. If a
   provider requires any of these to create or retain a required resource,
   reject it for this deployment. A later change in scope and budget must be
   documented separately; an account-level exception does not change this
   **₹0** budget. A billing alert or budget notification is not a hard
   spending cap.
3. Turn off auto-upgrade and other billable options where available. Confirm
   whether exceeding a free allowance blocks, throttles, pauses, or bills.
   Reject the provider if accidental charges cannot be reliably prevented or
   if the no-billing behavior cannot be established.
4. Use only a minimal demo workload and synthetic data. Avoid unnecessary
   image versions, high-volume builds, large document uploads, and continuous
   load tests that could consume quotas.
5. Review usage and billing dashboards after setup and regularly while active.
   Set provider alerts if available, but never treat alerts as proof that
   overspend is impossible.
6. Check GitHub Actions and GHCR usage/retention limits as part of the same
   review. Build/publish only what is needed and keep package access restricted.

## Stop and cleanup procedure

- Stop deployment work immediately if a required service is not available
  within verified no-cost limits, if usage is unclear, or if the provider
  indicates paid usage.
- Before removing any demo service, export any data that must be retained and
  confirm the export is usable. Deleting a database, storage bucket, or
  registry package may be irreversible.
- Disable deployed services and scheduled jobs, remove unused test resources,
  revoke credentials that are no longer needed, and confirm provider
  dashboards show no active resources or continuing usage. Check again after
  the provider's usage reporting interval.
- Do not remove or alter repository application code, Docker files,
  dependencies, `.env`, schemas, or AWS resources as part of this cleanup
  guidance.

## Unresolved cost decisions

Account-specific eligibility, payment-method requirements where public
documentation is inconclusive, actual quotas, and behavior at quota boundaries
remain unverified. The provider-documented limits and blockers checked for
this audit are summarized in
[module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md).
Until every required component is verified against current official terms and
the target account, the zero-cost deployment must not be represented as
guaranteed ₹0.

The official provider documentation checked for the current audit is linked
in [module-17-zero-cost-deployment.md](./module-17-zero-cost-deployment.md).
In particular, free-plan labels are not proof of no-billing: some plans
suspend or reject requests at a quota, while others can bill overages if a
payment method is present. Do not provision hosted services under this audit.
