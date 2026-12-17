# Release, Deploy & Versioning Workflow

Moved out of `AGENTS.md`; read this before bumping versions, editing the changelog, tagging, releasing, or deploying.

## Release Before Deploy (Only On `main`)

- Never create Git tags or GitHub releases on a feature/PR branch or before its PR is merged.
- Work reaches `main` either by merging/squashing a PR or by a direct commit to `main`. Once it is on `main` (and pushed), run `pnpm run release` (`scripts/release.mjs`, which creates the annotated tag `vX.Y.Z` on `HEAD` and the English GitHub release from `site/src/data/changelog.js`), then run `pnpm run deploy`. `scripts/deploy.mjs` enforces `main` branch, annotated tag `vX.Y.Z` on `HEAD`, and a matching `changelog.js` entry for production deploys. Never deploy uncommitted work.

## Version Bump & Changelog Policy (SemVer, Branches & PRs)

- **Patch (`x.y.Z`)**: Bug fixes, removals, cleanup (`node scripts/bump-version.mjs`).
- **Minor (`x.Y.0`)**: New functionality or substantial changes (`node scripts/bump-version.mjs --minor`, staging `package.json` so `.githooks/pre-commit` preserves it).
- **Major (`X.0.0`)**: Never bumped by agents; reserved for the user.
- **Every direct commit to `main` must include the bump and the changelog entry, staged in the same commit.** `.githooks/pre-commit` runs `scripts/check-version-changelog.mjs` on `main` (skipping merges/rebases) and **rejects** the commit if `package.json` is not greater than `HEAD`'s version or `site/src/data/changelog.js` has no entry for it. There is no silent auto-bump: run `node scripts/bump-version.mjs` (or `--minor`), prepend the entry for that new version, then `git add package.json site/src/data/changelog.js` and commit.
- On a feature branch, do not bump on intermediate commits (the hook does not block them). **Before opening any PR into `main`**, bump the version relative to `main`, prepend a concise English entry to `CHANGELOG_ENTRIES` in `site/src/data/changelog.js` (no tag/release yet), then run `pnpm run check:release` (checks against `origin/main`) and only then run `gh pr create`.
