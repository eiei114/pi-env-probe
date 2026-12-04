# Release

`pi-env-probe` publishes to npm through **Trusted Publishing (OIDC)** with GitHub
Actions. No `NPM_TOKEN` or long-lived npm token is stored in this repository or in
GitHub Secrets.

Pushing to `main`, including a version bump, runs CI only. It does not create a
tag, a GitHub Release, or an npm publish. Releasing is a separate authorized
action, never a side effect of ordinary maintenance.

## One-time npm setup

On npmjs.com, configure Trusted Publishing for `pi-env-probe`:

- Publisher: GitHub Actions
- Repository: `eiei114/pi-env-probe`
- Workflow filename: `publish.yml`

## How a release happens

1. Bump the version in a normal pull request against `main`. Use
   `--no-git-tag-version` so no local tag is left behind — `auto-release.yml`
   creates the tag:

   ```bash
   npm version patch --no-git-tag-version   # or minor / major
   git add package.json package-lock.json
   git commit -m "chore: release <version>"
   git push
   ```

2. After separate release authorization, dispatch `.github/workflows/auto-release.yml`
   on `main`, from the Actions tab or:

   ```bash
   gh workflow run auto-release.yml --ref main
   ```

   The workflow reads the `package.json` version and compares it with the newest
   existing `vX.Y.Z` tag (falling back to the dispatched commit's first parent
   when no release tag exists yet). It skips when the version did not change or
   when the tag already exists. Otherwise it runs `npm ci` and `npm run ci`,
   creates and pushes the `v<version>` tag, creates the GitHub Release with a
   compare link, and then dispatches `publish.yml` for that tag:

   ```bash
   gh workflow run publish.yml --ref "$TAG" -f ref="$TAG"
   ```

3. `publish.yml` checks the public npm registry first and skips
   `pi-env-probe@<version>` when that exact version is already published, so a
   re-dispatch stays green and idempotent. Otherwise it runs `npm ci`,
   `npm run ci`, configures OIDC auth, and runs `npm publish --access public`.

Do not run the release step as part of routine maintenance verification.

## Why the explicit handoff

`publish.yml` also runs on a manual `v*.*.*` tag push and when a GitHub Release
is published. Tags and releases created with `GITHUB_TOKEN` do not reliably fan
out into another workflow through those triggers, so `auto-release.yml` keeps
publishing reliable by dispatching `publish.yml` explicitly after creating the
tag and release. If you change the release flow, keep exactly one explicit
handoff path: `workflow_dispatch` from auto-release, `repository_dispatch`, or
`workflow_run`.

## Workflow requirements

- `permissions: id-token: write` on `publish.yml`
- `permissions: actions: write` and `contents: write` on `auto-release.yml`, so it
  can dispatch `publish.yml` and create the tag and release
- `auto-release.yml` triggered by `workflow_dispatch` only
- GitHub-hosted runner on Node.js 24, so the publish job uses a current npm CLI
  for Trusted Publishing
- No `NPM_TOKEN`
- `npm publish` from the configured workflow file

## Release checklist

- [ ] `package.json` `version` is bumped and `npm run ci` passes
- [ ] `npm pack --dry-run` contains only intended files
- [ ] `CHANGELOG.md` records the user-facing changes
- [ ] npm Trusted Publisher is configured for `publish.yml`
- [ ] Release was authorized separately from the change that bumped the version
