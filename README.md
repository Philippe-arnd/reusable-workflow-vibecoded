# Reusable Workflow Vibecoded 🚀

Reusable GitHub Actions workflows for projects built with the **Vibecoding** stack — React · Node · Express · Docker. Consumed by **KanbanVibecoded**, **JournalVibecoded**, **Ink-Gateway-App** and **Philapps-garage**, designed to accommodate any future project with the same stack.

> Consumer repos reference workflows as:
> ```yaml
> uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/<name>.yml@v1
> secrets: inherit
> ```

---

## 📦 Workflow Overview

| Workflow | Trigger | Jobs |
|:---------|:--------|:-----|
| [🧪 PR Validation](#-pr-validation) | `pull_request` | Lint · Build · Vitest · RLS · Coverage |
| [🔐 Security & Performance](#-security--performance) | `pull_request` | Gitleaks · Semgrep · Bundle size |
| [🐳 Docker Validation](#-docker-validation) | `push [tag release-*]` · `pull_request [Dockerfile]` | Build · Trivy scan · SBOM · Health check |
| [🔎 Dependency Review](#-dependency-review) | `pull_request` | CVE check · License check |
| [🤖 Auto Merge](#-auto-merge) | `workflow_run` | Verify checks · Squash merge |
| [🧹 Branch Cleanup](#-branch-cleanup) | `pull_request [closed]` | Delete merged branch |
| [🏷️ Auto Label](#️-auto-label) | `pull_request` | Label by changed files |
| [📏 Update Bundle Baseline](#-update-bundle-baseline) | `push [main]` | Build · Measure · Commit baseline |

---

## 🧪 PR Validation

Three parallel jobs feeding a single PR comment updated on every push.

```
quick-checks  ──┐
vitest-tests  ──┤──► report (PR comment  ·  sentinel: <!-- ci-test-results -->)
rls-tests     ──┘
```

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `install-command` | `npm ci` | Override for monorepos |
| `build-env` | — | Multiline `KEY=VALUE` injected into the build step |
| `test-env` | — | Multiline `KEY=VALUE` injected into the test step |
| `db-migration-command` | — | e.g. `npx drizzle-kit push` — skipped when empty |
| `db-rls-setup-command` | — | e.g. `node server/db/apply-rls.js` — skipped when empty |
| `rls-test-command` | — | Empty = RLS inline · Set = separate parallel job |
| `coverage-dir` | `coverage` | Use `server/coverage` for monorepos |
| `coverage-threshold` | `0` | Minimum line coverage % — `0` = no enforcement |

**DB setup sequence** (runs in both `vitest-tests` and `rls-tests` via the `setup-db` composite action):

| Step | Description |
|:-----|:------------|
| 1 | Create `app_user` (non-superuser — RLS policies are enforced) |
| 2 | Run `db-migration-command` if provided |
| 3 | Grant table/sequence permissions to `app_user` + `ALTER DEFAULT PRIVILEGES` |
| 4 | Run `db-rls-setup-command` if provided |

```yaml
jobs:
  validate:
    if: github.event.pull_request.draft == false
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-pr-validation.yml@v1
    secrets: inherit
    with:
      node-version: '24'
      postgres-db: my_test_db
      build-env: 'VITE_ENCRYPTION_KEY=ci-dummy-key'
      db-migration-command: npx drizzle-kit push --config=server/drizzle.config.js --force
      db-rls-setup-command: node server/db/apply-rls.js
      rls-test-command: node --test server/tests/test-rls.js
      test-env: |
        BETTER_AUTH_SECRET=ci-secret-minimum-32-chars
        BETTER_AUTH_URL=http://localhost:3000
      coverage-threshold: 80
```

---

## 🔐 Security & Performance

Three parallel jobs, results uploaded to the GitHub **Security** tab as SARIF.

```
secret-detection ──┐
security-scan    ──┤──► report (PR comment  ·  sentinel: <!-- ci-security-report -->)
bundle-analysis  ──┘
```

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `gitleaks-config-path` | `.gitleaks.toml` | Empty = built-in Gitleaks rules |
| `semgrep-extra-config` | — | Extra rulesets appended to `p/security-audit p/javascript p/react p/nodejs` |
| `bundle-client-dir` | `.` | Directory containing `dist/assets/` after build |
| `bundle-js-limit-kb` | `600` | Absolute mode — fail/warn when exceeded |
| `bundle-js-baseline-kb` | `0` | Set > 0 to activate **relative diff mode** |
| `bundle-warn-threshold-pct` | `10` | Relative diff mode — warn if increase > X% |

**Bundle modes**

| Mode | Activation | Behaviour |
|:-----|:-----------|:----------|
| Absolute | `bundle-js-baseline-kb: 0` (default) | ⚠️ when size exceeds limit |
| Relative diff | `bundle-js-baseline-kb > 0` | Shows Δ KB and % vs baseline · ⚠️ if increase > threshold |

```yaml
jobs:
  security:
    if: github.event.pull_request.draft == false
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-security-performance.yml@v1
    secrets: inherit
    with:
      semgrep-extra-config: '.semgrep.yml'
      bundle-client-dir: '.'
      bundle-js-limit-kb: 600        # absolute mode
      # bundle-js-baseline-kb: 543   # relative diff mode (alternative)
```

---

## 🐳 Docker Validation

Supports both single Dockerfile and Docker Compose. Triggers on release tag push (`release-*`) for release validation and on pull requests that modify Dockerfile-related files.

> **Tag pattern is configurable** — `release-*` is the recommended convention. Use `v*` if your project follows semver tags.

**🛢️ DB Upgrade Check** (job `db-upgrade-check`, PRs only): CI databases start empty, so a database major that cannot read an existing data directory (e.g. postgres 16 → 19) passes every other test and only breaks in production. This job reproduces the production situation: it starts each changed database service (postgres, mysql, mariadb, mongo, redis, valkey) with the base branch image, stops it, starts it again with the PR image on the same volume, and fails if it is not running and healthy without restarts. It takes about a minute, builds nothing, and is skipped when no database image changed.

When `run-trivy-scan: true`, two Trivy passes run after the build:
1. **SARIF scan** → results uploaded to the GitHub Security tab
2. **SBOM** → `sbom.spdx.json` (SPDX format) uploaded as a workflow artifact, retained 90 days

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `use-compose` | `false` | `true` for docker-compose projects |
| `image-tag` | `app:ci-test` | Tag for the built image (single mode) |
| `health-endpoint` | `/api/health` | HTTP path polled to confirm the app is up |
| `run-trivy-scan` | `true` | Scan the built image for OS/dependency CVEs + generate SBOM |
| `trivy-severity` | `CRITICAL,HIGH` | Severity levels to report |
| `trivy-fail-on-finding` | `false` | Fail the job on CVE findings (warn-only by default) |
| `trivy-compose-image` | — | Image name to scan in compose mode — empty = skip Trivy + SBOM |
| `db-upgrade-check` | `true` | On PRs, if a database image changes in the compose file, start it with the base branch image, restart it with the PR image on the same volume, and fail if it does not come back healthy |
| `compose-file` | `docker-compose.yml` | Compose file read by the DB upgrade check (works in both single and compose mode) |

```yaml
on:
  push:
    tags:
      - 'release-*'   # or 'v*' for semver projects
  pull_request:
    branches: [main]
    types: [opened, synchronize, reopened, ready_for_review]
    paths:
      - 'Dockerfile'
      - 'docker-compose*.yml'
      - '.dockerignore'

concurrency:
  group: docker-validation-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  docker:
    if: github.event.pull_request.draft != true
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-docker-validation.yml@v1
    secrets: inherit
    with:
      use-compose: false
      image-tag: my-app:ci-test
      build-args: '--build-arg VITE_ENCRYPTION_KEY=ci-dummy-key'
      health-endpoint: /api/health
      # trivy-compose-image: myapp-server:latest  # compose mode
```

---

## 🔎 Dependency Review

Thin wrapper around `actions/dependency-review-action@v4`.

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `fail-on-severity` | `high` | `low` / `moderate` / `high` / `critical` |
| `allow-licenses` | `MIT Apache-2.0 BSD…` | Allowed SPDX identifiers |
| `allow-dependencies-licenses` | — | `pkg:npm/<pkg>` exemptions for non-standard licenses (e.g. MPL-2.0 transitive deps like lightningcss) |
| `warn-only` | `false` | Report without blocking the PR |

```yaml
jobs:
  review:
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-dependency-review.yml@v1
    secrets: inherit
    with:
      allow-dependencies-licenses: 'pkg:npm/lightningcss'
```

---

## 🚦 One CI workflow + gate

The recommended setup: each project has a single `ci.yml` calling the blocks it needs, ending with a `gate` job. Auto-merge then watches one workflow and one check.

```yaml
# .github/workflows/ci.yml
name: CI
on:
  pull_request:
    branches: [main]

jobs:
  validation:
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-pr-validation.yml@v1
  # ... security-performance, dependency-review, docker-validation

  gate:
    needs: [validation]   # every other job
    if: always()
    runs-on: ubuntu-latest
    steps:
      - uses: Philippe-arnd/reusable-workflow-vibecoded/.github/actions/gate@v1
        with:
          needs: ${{ toJSON(needs) }}
```

In the auto-merge caller: `workflows: ['CI']` and `required-checks: gate`.

**Versions:** call with `@v1`. A merge here reaches projects only once the `v1` tag is moved: `git tag -f v1 main && git push -f origin v1`.

---

## 🤖 Auto Merge

Triggered by `workflow_run` when `CI` completes. Squash-merges the PR if every `required-checks` entry is `success`. Skips drafts, PRs with conflicts, and PRs carrying `block-label` or `needs-manual-migration`. Merges only the commit it checked.

| Input | Default | Description |
|:------|:--------|:------------|
| `required-checks` | — | Newline-separated check names, normally just `gate` |
| `merge-method` | `squash` | `squash` / `merge` / `rebase` |
| `block-label` | `major-update` | PRs with this label require manual review |
| `file-issue-on-failure` | `false` | Open an issue when a Renovate PR fails |

Full caller: [`examples/auto-merge.yml`](examples/auto-merge.yml).

---

## 🧹 Branch Cleanup

Deletes the source branch automatically after a PR is merged. Protects reserved branch names (`main`, `master`, `develop`, `staging`, and any extra names via `protected-branches`).

```yaml
on:
  pull_request:
    branches: [main]
    types: [closed]

jobs:
  cleanup:
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-branch-cleanup.yml@v1
    secrets: inherit
    with:
      base-branch: main
```

---

## 🏷️ Auto Label

Labels PRs automatically based on changed files using `actions/labeler@v5`. Requires a `.github/labeler.yml` in the calling repo.

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `configuration-path` | `.github/labeler.yml` | Path to the labeler config file |
| `sync-labels` | `true` | Remove labels when files no longer match |

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened]

jobs:
  label:
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-auto-label.yml@v1
    secrets: inherit
```

> An example configuration is in [`examples/labeler.yml`](examples/labeler.yml).

---

## 📏 Update Bundle Baseline

Triggered on `push` to `main` after a PR is merged. Rebuilds the bundle, measures JS/CSS sizes, and commits updated `bundle-js-baseline-kb` / `bundle-css-baseline-kb` values back to the specified workflow file. Only relevant for consumers using **relative diff mode**.

> ℹ️ No infinite loop risk — commits made by `GITHUB_TOKEN` do not re-trigger workflows.

**Key inputs**

| Input | Default | Description |
|:------|:--------|:------------|
| `bundle-client-dir` | `.` | Directory containing `dist/assets/` after build |
| `workflow-file` | — | Path to the workflow file to update (e.g. `.github/workflows/security-performance.yml`) |

```yaml
on:
  push:
    branches: [main]
    paths:
      - 'client/src/**'
      - 'client/package-lock.json'

jobs:
  update-baseline:
    uses: Philippe-arnd/reusable-workflow-vibecoded/.github/workflows/reusable-update-bundle-baseline.yml@v1
    secrets: inherit
    with:
      install-command: npm ci --prefer-offline
      build-command: npm run build
      bundle-client-dir: client
      workflow-file: .github/workflows/security-performance.yml
```

---

## ⚙️ Composite Actions

### `setup-db`

Used internally by `reusable-pr-validation.yml` in both the `vitest-tests` and `rls-tests` jobs. Eliminates duplication across the two jobs.

| Step | Action |
|:-----|:-------|
| 1 | Install PostgreSQL client |
| 2 | Wait for the service to be ready |
| 3 | Create `app_user` + grant `CONNECT` |
| 4 | Run `db-migration-command` (if set) |
| 5 | Grant table/sequence permissions |
| 6 | Run `db-rls-setup-command` (if set) |

### `browser`

Chromium and Playwright for a test of the built app. They are installed apart: the project's dependencies stay those of its lockfile, and the version is the same for every project.

```yaml
  browser:
    name: Browser check
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: '24'
          cache: npm
      - run: npm ci && npm run build
      - uses: Philippe-arnd/reusable-workflow-vibecoded/.github/actions/browser@v1
      - run: node scripts/browser-check.js   # and `browser` in the needs of `gate`
```

The script belongs to the project: it signs in and does what the app exists for. It loads Playwright with `createRequire(import.meta.url)('playwright')`, and the accessibility checker with `'@axe-core/playwright'`: call it on each screen the script goes through, once the animations are over. Examples: [Kanban](https://github.com/Philippe-arnd/KanbanVibecoded/blob/main/scripts/browser-check.js), [Journal](https://github.com/Philippe-arnd/JournalVibecoded/blob/main/scripts/browser-check.mjs).

---

## 📁 Examples

`examples/ci.yml` and `examples/auto-merge.yml` are the starting point for a new project. Keep `renovate.json` on `"platformAutomerge": false`, so that only this auto-merge merges.

---

## 🔖 Action Versions

| Action | Version |
|:-------|:--------|
| `actions/checkout` | `v6` |
| `actions/setup-node` | `v6` |
| `actions/upload-artifact` | `v6` |
| `actions/labeler` | `v5` |
| `actions/dependency-review-action` | `v4` |
| `actions/github-script` | `v8` |
| `docker/setup-buildx-action` | `v3` |
| `aquasecurity/trivy-action` | `0.28.0` |
| `gitleaks/gitleaks-action` | `v2` |
| `semgrep/semgrep-action` | `v1` |
| `github/codeql-action/upload-sarif` | `v4` |
| `peter-evans/find-comment` | `v4` |
| `peter-evans/create-or-update-comment` | `v5` |
