# iMBerio Agent Guidelines

## Versioning Policy (Base-10 Rollover)
- Format: `MAJOR.MINOR.PATCH` (`X.Y.Z`), starting cleanly from `2.8.0`.
- Normal bump increments `PATCH` (`2.8.0 -> 2.8.1 -> ... -> 2.8.9`).
- When `PATCH` reaches `10`, increment `MINOR` and reset `PATCH` to `0` (`2.8.9 -> 2.9.0`).
- When `MINOR` reaches `10`, increment `MAJOR` and reset `MINOR` and `PATCH` to `0` (`2.9.9 -> 3.0.0`).
- Always bump via `npm run bump` (runs `scripts/bump-version.js`) and update `RELEASE_NOTES.md`.
- `.github/workflows/build.yml` enforces this rule automatically: it normalizes `version` and, on `push` when a tag already exists, auto-increments with base-10 rollover.

## Release & Fork Hygiene
- Sync `version`, `package.json`, and `RELEASE_NOTES.md` on every app release.
- Add any new fork-owned files to `FORK_FILES` in `.github/workflows/sync-upstream.yml`.
- After editing Hub plugins/themes under `hub/`, run `node scripts/generate-hub-registry.js`.
- Run `npm run dist` and `npm test` before committing app changes.
- Always `git fetch origin main` before pushing to preserve collaborator commits.
