# Module 18: Database Migration and Rollback

## Current state and serialized execution

The repository has a linear Alembic history with head `c4e6f7a8b9d0`. Compose
runs one `migrate` service with `alembic upgrade head` before starting the API,
worker, and Beat; see the [Compose guide](./module-16-docker-compose.md). This
is a local topology, not a production migration lock. A release system must
run exactly one migration job at a time; application replicas must not each
run migrations.

Before a migration, verify the expected current and target Alembic revisions,
review the migration and its data effects, and confirm the application release
is compatible with the schema transition. Use the migration files from the
same reviewed release artifact. Do not retry a failed or interrupted
migration blindly; inspect the database state and Alembic version table first.

No production migration, backup restore, or recovery drill is established by
this repository. These procedures are guidance, not evidence that recovery
has been tested.

## Safe changes: expand and contract

Prefer changes that can be applied while both the old and new application
versions run:

1. **Expand:** Add nullable columns, tables, or indexes and keep existing
   behavior intact. Avoid requiring new fields before all running code can
   provide them.
2. **Deploy compatible code:** Support both old and new schema forms where
   needed. For a backfill, make the operation resumable and safe to repeat;
   verify its row counts and invariants.
3. **Switch usage:** Move reads and writes to the new representation and
   confirm old application instances and background jobs no longer depend on
   the old schema.
4. **Contract later:** Remove old columns, tables, or compatibility code only
   in a later release after verifying they are unused and taking the required
   backup.

Serialize the migration step and record its start, result, source commit, and
resulting Alembic revision. Do not let an application rollback race with a
schema migration.

## Backups and restore requirements

Before a destructive or otherwise high-risk migration, require a consistent,
independent database backup and a verified restore procedure. Back up
associated object data as well as database rows when a recovery depends on
both. Record the backup identifier and the recovery point, and verify that
the restored data and application can be used before considering the backup
usable. Define retention and acceptable data-loss/recovery-time objectives
before production use.

Compose's named volumes are persistence for local development, not backups.
`docker compose down --volumes` deletes those volumes; the
[Compose guide](./module-16-docker-compose.md) requires independent backups
before an intentional reset. No database or object-storage restore has been
validated here.

## Application rollback versus database rollback

An application rollback means redeploying a previously recorded, immutable
image digest as described in the [release process](./module-18-release-process.md).
Do this only when that application version is compatible with the current
schema. Expand-and-contract changes are intended to preserve this option.

A database rollback is different: `alembic downgrade` runs migration code in
reverse and may drop schema or discard data. Do not automatically downgrade
when an application release fails. Prefer a forward corrective migration
unless a specific downgrade has been reviewed and tested for the actual data.
Restoring a backup is a separate recovery decision: it can discard writes
made after the backup and must be coordinated with the application version
and any associated object data.

## Destructive migration precautions

Treat table/column drops, data rewrites, narrowing constraints, and status
remapping as destructive until proven otherwise. Review affected rows and
lock/runtime impact, use a staged expand-and-contract rollout, obtain explicit
approval, and verify the backup restore before applying the destructive
change.

The current history demonstrates why a `downgrade()` function alone is not
proof of safe rollback. Revision `c4e6f7a8b9d0` seeds subscriptions from
existing tenants, while its downgrade drops the subscriptions, entitlements,
and plans tables. Revision `c9ad46b20817` removes project lifecycle columns
on downgrade. Revision `d68f0ce35a91` normalizes task statuses and priorities
without restoring their original values on downgrade.

## Verification and recovery

Verify migration behavior against a disposable PostgreSQL database using the
same major version and relevant extensions/configuration as the target. For
example, in that isolated environment:

```shell
alembic heads
alembic history
alembic upgrade head
alembic current
```

Check the resulting revision, schema, data invariants, application tests, and
health/readiness before proceeding. Exercise downgrade and restore only on
disposable data, and only for the specific revisions and recovery path under
review. A successful `alembic heads` or SQL-generation command alone does not
prove that an online migration or restore works.

If a migration fails, stop further rollout, preserve logs, inspect
`alembic_version` and the actual schema/data state, and take a snapshot before
repair attempts. Do not assume the migration was fully rolled back. Choose a
reviewed forward fix or restore path, verify the resulting revision and
application compatibility, and resume only after the failure cause is
understood. No recovery path is claimed as tested by these instructions.

### Offline SQL generation limitation

`alembic upgrade head --sql` currently fails at revision `c4e6f7a8b9d0`.
That migration queries existing tenant IDs with
`op.get_bind().execute(...).scalars()` to seed subscriptions. Alembic's
offline SQL-generation context has no live query result, so it raises
`AttributeError: 'NoneType' object has no attribute 'scalars'`. Do not use
offline SQL generation as a successful full-chain migration check. The
repository has not verified an online upgrade against a disposable PostgreSQL
database as part of this documentation change. If offline SQL output becomes
a requirement, first make the data operation offline-compatible and verify
the result; until then, use an isolated online database for migration testing.
