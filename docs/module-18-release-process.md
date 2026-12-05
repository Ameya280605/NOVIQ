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
version. This change does not create a release tag or image.

Backend CI validates `v`-prefixed SemVer tags as annotated tags and checks that
the tag target, checked-out `HEAD`, and GitHub source SHA agree. It builds the
image without pushing it and verifies that the OCI version and revision labels
match the tag and source SHA.

The latest recorded hosted run passed on commit
`65cc2f03e7e12115bd3371eac0f65522c6937cf6`
([run 8](https://github.com/Ameya280605/NOVIQ/actions/runs/47505055781)).
It was a branch push, so the tag-validation step was skipped. No release tag
is present in the repository; tag-specific validation must pass before treating
a release as validated. This hosted run predates the current uncommitted
changes.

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

Build release images from the annotated Git release tag and pass the tag and
full commit SHA as Docker build arguments. From a clean checkout:

```powershell
$tag = "v1.2.0"
git checkout --detach $tag
$version = git describe --exact-match --tags HEAD
$revision = git rev-parse HEAD
docker build `
  --build-arg "NOVIQ_VERSION=$version" `
  --build-arg "GIT_REVISION=$revision" `
  --tag "noviq:$version" `
  --tag "noviq:sha-$revision" `
  .
```

The Dockerfile defaults these arguments to `0.0.0-local` and `unknown`, so
ordinary local Docker and Compose builds continue to work without release
arguments. Inspect the built image's `org.opencontainers.image.version` and
`org.opencontainers.image.revision` labels before recording it:

```powershell
docker image inspect "noviq:$version" --format '{{json .Config.Labels}}'
```

Use unique version and full-SHA tags; never move or reuse them. Docker tags
are names, not inherently immutable references. The immutable release
reference is `<registry>/<image>@sha256:<image digest>`, and `latest` must
not be used as a release or deployment reference.

After an image is available from a registry, verify its manifest digest with
`docker buildx imagetools inspect <registry>/<image>:<tag>` and compare the
reported digest to the release notes. Use that exact digest reference anywhere
the release image is consumed. For a local-only image,
`docker image inspect --format '{{.Id}}'` reports its image/config ID; this is
not a registry manifest digest and must not be recorded as one.

This document defines release metadata and local build commands only; it does
not publish an image, use a registry, create a release, or configure
deployment automation.
