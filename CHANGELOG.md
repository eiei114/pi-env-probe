# Changelog

## [Unreleased]

## [0.4.5] - 2026-12-29

### Changed

- Bump the `@earendil-works/*` development pins to 1.10.0 and refresh Pi SDK smoke evidence.

## [0.4.4] - 2026-12-22

### Changed

- Dependabot: chore(deps-dev): bump the npm-dependencies group across 1 directory with 3 updates (#104).

## [0.4.3] - 2026-12-18

### Fixed

- Scope the shell-availability findings to the platform that ships each shell: `pwsh_not_in_path` is now reported on Windows only, so a healthy macOS or Linux environment no longer carries a finding for a shell it never asked for and can reach the documented clean `risks: []`. `bash_not_in_path` is still reported wherever bash is absent, `pwsh_in_path` keeps its value in the JSON payload, and the risk vocabulary and shell → runtime → path → encoding order are unchanged. Text mode keeps the information in its header as `PowerShell 7: available`, or `PowerShell 7: not installed (optional on this platform)` off Windows, instead of a `Finding:` line. The rule now lives in one exported helper, `shellRiskFindings(platform, bashInPath, pwshInPath)`.

## [0.4.2] - 2026-12-15

### Added

- Accept `--format json|text` (and the `--format=json|text` forms) on the `/env-probe` Pi command: the command now shares the CLI argument parser and formatters, prints the human-readable summary in text mode, and reports `Usage: env-probe [--format json|text]` as an error notification instead of silently printing JSON for an unsupported value, unknown flag, or stray argument.
- Report `encoding_not_utf8` in `risks` (JSON and text mode) when `LC_CTYPE` or `LANG` is set to a locale that does not name UTF-8 — including `C`, `POSIX` and legacy code pages such as `ja_JP.cp932` — so a non-UTF-8 console is no longer reported as clean. The finding is appended after the path risks, the `encoding` field keeps its documented value and `"utf8"` fallback, and text mode names the value class only instead of echoing the raw environment value.

### Changed

- Report a rejected `/env-probe` argument on stderr when Pi has no UI: a headless run (`pi -p`, RPC) now writes `Usage: env-probe [--format json|text]` instead of returning silently, matching `bin/env-probe.js`. With a UI the same text is still an error notification, and the success path is unchanged.

### Fixed

- Trim leading whitespace from probed runtime version strings (`node_version`, `bun_version`, `python_version`) so shim output like `  v20.x.x` is reported as `v20.x.x`; all-whitespace output still reports the runtime as unavailable (`null`).

## [0.3.1] - 2026-12-08

### Added

- Recognize `fish` as a detected shell: accept `fish` from `SHELL`, probe `fish --version` in the fallback path after bash/pwsh/zsh, and count fish in PATH toward `shell_available`. The result shape is unchanged (no new fields).

## [0.3.0] - 2026-12-07

### Added

- Report `non_ascii_scan_unavailable` in `risks` (JSON and text mode) when the current working directory cannot be read, so a skipped non-ASCII path check is visible instead of looking like a clean scan. `has_non_ascii_paths_in_cwd` keeps its documented meaning and stays `false` in that case.

## [0.2.2] - 2026-12-05

### Changed

- Pin every GitHub Actions `uses:` reference in `ci.yml`, `auto-release.yml` and `publish.yml` to an immutable 40-character commit SHA with a trailing `# vX.Y.Z` version comment, and add a guard test that fails when a floating `@v*` action ref comes back.
- Refresh the README against the template README rules: add the `Security` and `Links` sections and the Trusted Publishing badge, describe the manual `auto-release.yml` → `publish.yml` release flow instead of `git push --follow-tags`, and make the package-contents table complete.
- Add `docs/release.md` with the Trusted Publishing setup, the release workflow handoff, and a release checklist; ship it in the npm package so README links resolve from the published README.
- Classify `SHELL` and Windows `ComSpec` by their executable name instead of matching substrings anywhere in the path, so `/opt/bash-tools/bin/fish` no longer reports `bash` and `C:\Tools\PowerShell\CMD.EXE` reports `cmd`.
- Reject unsupported CLI options: a missing or unsupported `--format` value, unknown flag, or unexpected positional argument writes a short usage error to stderr, exits non-zero, and writes no diagnostic output to stdout.
- Bump the `@earendil-works/*` development pins to 1.6.0 and refresh Pi SDK smoke evidence.

### Fixed

- Text mode (`--format text`) now cuts oversized output at a whole finding line and appends a `[Output truncated: showing the first N of M findings.]` notice instead of ending mid-word without a trailing newline. The 4096-character ceiling is unchanged.
- Treat blank runtime version output as unavailable and try `python` on POSIX when `python3` returns no version.

## [0.2.0] - 2026-11-18

### Added

- Add opt-in human-readable CLI text output via `--format text` / `--format=text` while keeping JSON output as the default and unchanged.

## [0.1.13] - 2026-11-17

### Changed

- Bump the Pi SDK development pins to 1.5.2 and refresh behavior-v2 smoke evidence against the actual Windows host.

## [0.1.12] - 2026-11-07

### Changed

- Verify the existing Pi SDK 1.5.0 development pins against the actual Windows host and refresh behavior-v2 smoke evidence.

## [0.1.11] - 2026-11-03

### Changed

- Update the `@earendil-works/pi-ai` development pin to 1.4.0 and refresh Pi SDK smoke evidence.

## [0.1.10] - 2026-11-02

### Changed

- Derive actual-host smoke checks from the exact Pi SDK versions pinned in the package manifest.
- Update the `@earendil-works/pi-agent-core` development pin to 1.4.0.

## [0.1.9] - 2026-10-16

### Changed

- Pin Pi SDK development dependencies to 1.2.0 and verify the extension in the actual Pi host.

## [0.1.8] - 2026-10-12

### Changed

- Pin the Pi SDK development dependencies to 1.1.0 and verify the extension in the actual Pi host.

## [0.1.7] - 2026-09-30

### Changed

- Update `@earendil-works/pi-*` dependencies to `0.99.1`.


## 0.1.6 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.1.5 - 2026-08-22

### Changed

- Merge the 2026-08-22 managed OSS dependency and maintenance PR batch.

### Changed

- Bump package version to `0.1.3` for the next patch release.

- Align package metadata and extension patterns with pi-extension-template 0.80.x baseline (DOT-823)

## 0.1.2 - 2026-07-04

- retry npm publish after npm registry/trusted publisher settings repair
- normalize CLI bin entries for npm publish metadata

## 0.1.1 - 2026-07-04

- add Buy Me a Coffee support button to the README
- add GitHub funding metadata via `.github/FUNDING.yml`

## 0.1.0 - 2026-07-04

- initial release of `pi-env-probe`
