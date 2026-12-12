# Release, Deploy & Versioning Workflow

Moved out of `AGENTS.md`; read this before bumping versions, editing the changelog, tagging, releasing, or deploying.

## Release Before Deploy (Only On `main`)

- Never create Git tags or GitHub releases on a feature/PR branch or before its PR is merged.
- Work reaches `main` either by merging/squashing a PR or by a direct commit to `main`. Once it is on `main` (and pushed), run `pnpm run release` (`scripts/release.mjs`, which creates the annotated tag `vX.Y.Z` on `HEAD` and the English GitHub release from `site/src/data/changelog.js`), then run `pnpm run deploy`. `scripts/deploy.mjs` enforces `main` branch, annotated tag `vX.Y.Z` on `HEAD`, and a matching `changelog.js` entry for production deploys. Never deploy uncommitted work.

## Version Bump & Changelog Policy (SemVer, Branches & PRs)

- **Patch (`x.y.Z`)**: Bug fixes, removals, cleanup (`node scripts/bump-version.mjs`).
- **Minor (`x.Y.0`)**: New functionality or substantial changes (`node scripts/bump-version.mjs --minor`, staging `package.json` so `.githooks/pre-commit` preserves it).
- **Major (`X.0.0`)**: Never bumped by agents; reserved for the user.
- `.githooks/pre-commit` auto-bumps patch **only** on direct commits to `main` (skips feature branches, merges/rebases, and staged `package.json` version bumps).
- **Gotcha — changelog commit on `main` bumps again**: `release.mjs` needs a `changelog.js` entry matching the current `package.json` version, but committing that entry directly on `main` triggers another patch bump. So on `main`, write the entry for the **next** version (current + 1) and let the hook bump to it; or stage the version bump yourself in the same commit (`node scripts/bump-version.mjs` + `git add package.json`) so the hook skips.
- On a feature branch, do not bump on intermediate commits. Right before opening the PR into `main`, bump the version if not yet bumped relative to `main` and prepend a concise English entry to `CHANGELOG_ENTRIES` in `site/src/data/changelog.js` (no tag/release yet).
