---
name: ship
description: Ship the current changes as a new Kinsen release - verify, commit, open and merge a PR, tag a new semver version, publish a GitHub release with user-facing notes, and deploy to production. Use when the user types /ship.
argument-hint: "[patch|minor|major|vX.Y.Z]"
disable-model-invocation: true
---

# /ship

Takes the working tree from "changes done" to "live in production as a tagged release".
Invoking `/ship` is the user's go-ahead for every step below (commit, push, PR, merge, tag,
release, deploy). Do not ask again between steps; stop only on a failure or a real ambiguity.

Optional argument: `patch`, `minor`, `major`, or an explicit `vX.Y.Z` to override the version bump.

## 1. Look before touching anything

- `git status --short`, `git branch --show-current`, `git diff --stat`, `git log --oneline -5`.
- Decide what belongs in this release. **Stage files explicitly by path, never `git add -A`.**
  Leave out files that are not part of the work (stray untracked files the user did not ask
  about, scratch files, `.env*`, credentials). Mention what you left out in the final report.
- Never use `git stash -u` or anything else that moves the user's untracked files.
- If there is nothing to ship (clean tree, nothing ahead of `origin/main`), say so and stop.

## 1b. Changelog

Add an entry for the new version at the top of `apps/web/src/features/changelog/changelog.ts`
(version, date, short title, user-facing changes) so it is part of the same commit. The sidebar
version link and the Changelog page read from it.

## 2. Verify

Run from the repo root, and fix or stop on failure:

```sh
pnpm --filter @kinsen/budget-domain build
pnpm --filter @kinsen/web exec tsc -b
pnpm test
```

- If a test fails, check whether it is in a file you are not shipping (for example a
  pre-existing untracked test). If it is unrelated, continue and say so in the report.
  If it is caused by the changes, fix it before continuing. Never skip or delete a test to pass.
- UI changes: if you have not already looked at them in this conversation, check them in a browser
  (see the `run` skill / the e2e harness `?asset-tracker-e2e=1`) before shipping.

## 3. Branch, commit, PR, merge

1. If on `main`, create a branch named from the change (`feat/...`, `fix/...`). If already on a
   feature branch, keep it.
2. Commit the explicitly staged files. Conventional message (`feat(web): ...`, `fix(web): ...`),
   short body on the why. End with the attribution trailer given in the system reminder
   (`Co-Authored-By: ...`).
3. `git push -u origin HEAD` (never force-push).
4. `gh pr create --base main` with a summary, a test plan, and the PR attribution line from the
   system reminder at the end of the body.
5. `gh pr merge --merge --delete-branch`. If merge is blocked (checks, branch protection), report
   the blocker and stop. Do not bypass it.
6. Make sure you end on `main` with the merge commit: `git checkout main && git pull --ff-only`.

## 4. Version

- Latest version: `git tag --sort=-v:refname | head -1` (tags look like `v1.4.0`).
- Bump (unless the argument overrides it), based on the commits since that tag:
  - **major**: breaking change (data format, API contract, removed feature).
  - **minor**: any `feat`.
  - **patch**: only fixes, polish, refactors, docs, tests.
- Tag the merge commit on `main` with an annotated tag and push it:

```sh
git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z
```

## 5. GitHub release

`gh release create vX.Y.Z --title vX.Y.Z --notes-file <file>` (write the notes to the scratchpad
directory, not the repo). Match the style of previous releases (`gh release view v1.4.0`):

```
## What's new
- <user-facing change, in plain language, what the user can now do or no longer hits>
- ...

PR: #<number>
```

Describe behaviour, not files. No internal jargon, no commit hashes.

## 6. Deploy

```sh
scripts/update-prod.sh --force
```

`--force` is needed because the merge already moved local `main`, so the script would otherwise
report "already up to date" and skip the build. Then confirm:

- the script ends with `{"status":"ok","database":"ok"}` and `Deployed: <url>`;
- `curl -s -o /dev/null -w "%{http_code}" <url>` returns 200.

If the deploy fails, report the error output. Do not retry blindly, and do not roll back the tag
or release unless the user asks.

## 7. Report

Finish with a short summary: version, PR link, release link, live URL, what was left out of the
release (and why), and any test failure you judged unrelated. Remind that installed PWAs pick up the
new version on the next update prompt or a hard refresh.
