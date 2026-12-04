# Module 18: Release Process

## Versioning and Git tags

NOVIQ uses Semantic Versioning: `MAJOR.MINOR.PATCH`. Increment the major
version for incompatible changes, minor for backward-compatible features, and
patch for backward-compatible fixes. Pre-releases use SemVer identifiers such
as `v1.2.0-rc.1`.

Name release tags `vMAJOR.MINOR.PATCH` (for example, `v1.2.0`). Create an
annotated tag on the exact commit that passed CI, with a matching release
message:

```shell
git tag -a v1.2.0 -m "NOVIQ v1.2.0"
git show --no-patch --decorate=full v1.2.0
```

Do not move or reuse a release tag. Correct a published release with a new
version. No release tag is created by this documentation change.

## Changelog and release notes

Keep unreleased changes under `[Unreleased]` in the root
[CHANGELOG.md](../CHANGELOG.md). For each release, add a dated
`[MAJOR.MINOR.PATCH]` entry and summarize notable additions, changes, fixes,
and breaking changes.

Include this traceability metadata in the release notes:

```text
Commit SHA: <full source commit SHA>
Alembic head: <migration revision>
Docker image: <registry>/<image>@sha256:<image digest>
```

Fill in the image digest after the release image has been built. It identifies
the exact image associated with the source commit and migration head.

## Docker image references

Use the immutable digest reference
`<registry>/<image>@sha256:<image digest>` when identifying a release image.
Do not use `latest` as a release or deployment reference. A version tag may
help people find an image, but it is mutable and must not replace the digest
in release records or deployment configuration.

This document defines release metadata and naming only; it does not publish an
image, create a release, or configure deployment automation.
