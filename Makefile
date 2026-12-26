.PHONY: dev build preview format format-check lint lint-fix types types-canary types-e2e types-e2e-canary i18n-check i18n-freshness i18n-hardcoded i18n-hardcoded-canary i18n-hardcoded-update i18n-untranslated file-length no-ssr-token audit-images audit-soft-404 audit licensecheck audit-deps check fix test test-coverage test-e2e generate-api bump-version bump-minor release e2e-setup e2e-run e2e e2e-teardown e2e-stripe-start e2e-stripe-stop e2e-stripe-check

# ─────────────────────────────────────────────
# Development
# ─────────────────────────────────────────────

dev:
	pnpm dev

build:
	pnpm build

preview:
	pnpm preview

# ─────────────────────────────────────────────
# Code Quality — individual checks
# ─────────────────────────────────────────────

format:
	pnpm prettier --write .

format-check:
	pnpm prettier --check .

lint:
	pnpm eslint . --max-warnings 0

lint-fix:
	pnpm eslint . --fix

types:
	pnpm svelte-kit sync && pnpm svelte-check --tsconfig ./tsconfig.json

# Prove the gate above can actually fail. `make types` passed vacuously for an
# unknown number of merges (#704) — svelte-check reported "0 errors" over a
# program containing no project files. Only a deliberately injected error
# detects that; the scanned-file count does not.
types-canary:
	@./scripts/check-type-gate-armed.sh

# The E2E suite is outside the app's tsconfig, so it has its own (#976).
types-e2e:
	pnpm svelte-kit sync && pnpm exec tsc -p tests/e2e/tsconfig.json

types-e2e-canary:
	@./scripts/check-e2e-type-gate-armed.sh

i18n-check:
	pnpm i18n:compile

# Assert the compiled Paraglide bundle (src/lib/paraglide/messages/*.js) covers
# every key in messages/*.json, BEFORE i18n-check recompiles it out from under
# us. A stale bundle here means messages/*.json changed and `pnpm
# paraglide:compile` wasn't re-run locally (the bundle is gitignored) — any page referencing the
# missing key hard-500s at runtime (#789). Also the first step of `pnpm build`
# so the same staleness fails a build, not just `make check`.
i18n-freshness:
	@node scripts/check-paraglide-freshness.mjs

# Guard against shipping untranslated user-facing copy: fails if a NEW hardcoded
# string (toast / aria-label / placeholder / title / alt / visible text) appears
# outside the catalog. SEO landing pages are excluded; legitimate non-prose lives
# in scripts/i18n-hardcoded-baseline.json or carries an `i18n-ignore` comment.
i18n-hardcoded:
	@node scripts/check-i18n-hardcoded.mjs

# Regenerate the baseline after intentionally accepting non-translatable literals.
# Guard against shipping the English string as a "translation": fails when a target
# locale's value is byte-identical to English and the pair is not recorded in
# scripts/i18n-identical-allowlist.json. No --update flag by design.
i18n-untranslated:
	@node scripts/check-i18n-untranslated.mjs

# Asserts the gate above can actually fail (a known leak, via a symlinked path).
i18n-hardcoded-canary:
	@node scripts/check-i18n-hardcoded-canary.mjs

i18n-hardcoded-update:
	@node scripts/check-i18n-hardcoded.mjs --update

file-length:
	@./scripts/check-file-length.sh

no-ssr-token:
	@./scripts/check-no-ssr-token.sh

audit-images:
	pnpm audit:images

audit-soft-404:
	pnpm tsx scripts/audit-soft-404.ts

# ─────────────────────────────────────────────
# Dependency security — backend parity (deps.yml / nightly-audit.yml)
# ─────────────────────────────────────────────

# Fail on known CVEs in shipped (production) dependencies at high severity or above.
# Non-applicable advisories are documented in package.json -> pnpm.auditConfig.ignoreGhsas.
# Mirrors the backend's `make audit` (pip-audit --strict).
audit:
	pnpm audit --prod --audit-level=high

# Fail if a copyleft / source-available license enters the dependency tree.
# Mirrors the backend's `make licensecheck`.
licensecheck:
	node scripts/check-licenses.mjs

# Both dependency gates together (what the deps.yml workflow runs).
audit-deps: audit licensecheck

# ─────────────────────────────────────────────
# Combined checks — run before committing
# ─────────────────────────────────────────────

# Equivalent to backend's `make check`: format, lint, types, i18n, file-length
# i18n-check runs before the type checks: it compiles the Paraglide messages that
# svelte-check resolves `$$lib/paraglide/*` against, and the canary refuses to run
# without them (see scripts/check-type-gate-armed.sh).
check: format-check lint i18n-freshness i18n-check i18n-untranslated types types-canary types-e2e types-e2e-canary i18n-hardcoded i18n-hardcoded-canary file-length no-ssr-token audit-images

# Auto-fix everything that can be auto-fixed
fix: format lint-fix

# ─────────────────────────────────────────────
# Testing
# ─────────────────────────────────────────────

test:
	@pnpm vitest run 2>&1 | tee .tests.output.full; \
	exit_code=$${PIPESTATUS[0]}; \
	if [ $$exit_code -eq 0 ]; then rm -f .tests.output.full .tests.output; \
	else sed -n '/^⎯.*FAILED/,$$p' .tests.output.full > .tests.output; rm -f .tests.output.full; \
	echo "\nTest failures saved to .tests.output"; fi; \
	exit $$exit_code

test-coverage:
	pnpm vitest run --coverage

test-e2e:
	pnpm playwright test

# ─────────────────────────────────────────────
# E2E — full-stack quality-of-life targets
# ─────────────────────────────────────────────

BACKEND_DIR := ../revel-backend

# Spin up + migrate + reseed the backend for an E2E run (the backend's e2e-seed
# runs the migrations itself): docker + PgBouncer + a
# daemonized gunicorn (pid/log at $(BACKEND_DIR)/.e2e-gunicorn.*), preceded by
# the canonical reseed. Idempotent — the forwarder of an earlier setup and any
# stale backend on :8000 are stopped first (the forwarder first: its client
# socket to :8000 makes the backend's stop-e2e abort). A `stripe listen` that
# was started by hand stops setup with an error, for the same reason (see
# e2e-stripe-check). Then it installs any Playwright browser the pinned
# Playwright version lacks (a no-op when present; after a version bump every
# Firefox/WebKit spec otherwise fails at launch) and starts the `stripe listen`
# webhook forwarder (see e2e-stripe-start).
# Don't run from worktrees: one backend, one :8000.
e2e-setup:
	@test -d $(BACKEND_DIR) || { echo "❌ $(BACKEND_DIR) not found — expected the backend checkout next to this repo"; exit 1; }
	$(MAKE) e2e-stripe-stop
	$(MAKE) e2e-stripe-check
	$(MAKE) -C $(BACKEND_DIR) e2e-seed
	$(MAKE) -C $(BACKEND_DIR) run-e2e-daemon
	pnpm exec playwright install chromium firefox webkit
	$(MAKE) e2e-stripe-start

# Start `stripe listen` in the background (pid/log at .e2e-stripe.*) so the
# Stripe journeys get their webhooks. Without it those specs FAIL (they never
# skip; see tests/e2e/README.md). Needs a logged-in Stripe CLI (`stripe login`;
# the test-mode key expires after ~90 days) whose signing secret is one the
# backend accepts: STRIPE_WEBHOOK_SECRETS (comma list) when set, else
# STRIPE_WEBHOOK_SECRET, from the environment first, then $(BACKEND_DIR)/.env,
# as in the backend's settings/stripe.py. A missing CLI, an expired login or a
# secret mismatch only WARN: the rest of the suite still runs.
# Opt out: E2E_STRIPE=0 (then run your own forwarder, e.g. `make run-stripe` in
# the backend; the backend's stop-e2e refuses to run while it is up).
E2E_STRIPE_PID := .e2e-stripe.pid
E2E_STRIPE_LOG := .e2e-stripe.log
e2e-stripe-start:
	@if [ "$${E2E_STRIPE:-1}" = "0" ]; then echo "ℹ️  E2E_STRIPE=0: not starting stripe listen"; exit 0; fi; \
	if ! command -v stripe >/dev/null 2>&1; then \
		echo "⚠️  Stripe CLI not found: the Stripe journeys will FAIL. Install it, then run 'stripe login'."; exit 0; fi; \
	if [ -f $(E2E_STRIPE_PID) ] && ps -p "$$(cat $(E2E_STRIPE_PID))" -o command= 2>/dev/null | grep -q "stripe listen"; then \
		echo "✅ stripe listen already running (pid $$(cat $(E2E_STRIPE_PID)))"; exit 0; fi; \
	$(MAKE) --no-print-directory e2e-stripe-check || exit 1; \
	cli_secret=$$(stripe listen --print-secret 2>/dev/null); \
	if [ -z "$$cli_secret" ]; then \
		echo "⚠️  'stripe listen --print-secret' failed (not logged in, or the key expired): run 'stripe login'. The Stripe journeys will FAIL."; exit 0; fi; \
	env_value() { if ! v=$$(printenv "$$1"); then \
		v=$$(grep -E "^(export )?$$1=" $(BACKEND_DIR)/.env 2>/dev/null | tail -1 | cut -d= -f2-); fi; \
		printf '%s' "$$v" | tr -d "\"' "; }; \
	be_secrets=$$(env_value STRIPE_WEBHOOK_SECRETS); \
	if [ -z "$$be_secrets" ]; then be_secrets=$$(env_value STRIPE_WEBHOOK_SECRET); fi; \
	if ! printf '%s\n' "$$be_secrets" | tr ',' '\n' | grep -qxF "$$cli_secret"; then \
		echo "⚠️  The Stripe CLI signing secret is not in the backend's STRIPE_WEBHOOK_SECRETS / STRIPE_WEBHOOK_SECRET (environment or $(BACKEND_DIR)/.env)."; \
		echo "    The backend will reject every forwarded webhook. Add the output of 'stripe listen --print-secret'."; fi; \
	nohup stripe listen --all-snapshot --forward-to localhost:8000/api/stripe/webhook > $(E2E_STRIPE_LOG) 2>&1 & \
	echo $$! > $(E2E_STRIPE_PID); \
	i=0; while [ $$i -lt 30 ]; do \
		if grep -q "Ready!" $(E2E_STRIPE_LOG) 2>/dev/null; then \
			echo "✅ stripe listen up (pid $$(cat $(E2E_STRIPE_PID)), log: $(E2E_STRIPE_LOG))"; exit 0; fi; \
		sleep 1; i=$$((i+1)); done; \
	echo "⚠️  stripe listen did not report Ready in 30s: see $(E2E_STRIPE_LOG)"

# Fail when a `stripe listen` that e2e-stripe-start did not start is running:
# a second forwarder would deliver every webhook twice, and its socket to :8000
# makes the backend's stop-e2e abort. Matches the `stripe` binary itself, never
# a shell whose command line merely contains the words. Skipped with E2E_STRIPE=0.
e2e-stripe-check:
	@if [ "$${E2E_STRIPE:-1}" = "0" ]; then exit 0; fi; \
	own=$$(cat $(E2E_STRIPE_PID) 2>/dev/null); \
	for pid in $$(pgrep -x stripe 2>/dev/null); do \
		[ "$$pid" = "$$own" ] && continue; \
		if ps -p "$$pid" -o args= 2>/dev/null | grep -qE '(^|/)stripe( .*)? listen( |$$)'; then \
			echo "❌ A stripe listen started outside make e2e-setup is running (pid $$pid)."; \
			echo "   Stop it first (make e2e-setup starts its own), or run with E2E_STRIPE=0 to keep it."; \
			exit 1; fi; \
	done

# Stop the forwarder that e2e-stripe-start started, and wait until it is gone:
# the backend's stop-e2e runs next and aborts on any client socket to :8000.
# The pid file is then emptied, so a later process that reuses the pid is
# never taken for ours.
e2e-stripe-stop:
	@if [ -f $(E2E_STRIPE_PID) ]; then \
		pid=$$(cat $(E2E_STRIPE_PID)); \
		if [ -n "$$pid" ] && ps -p "$$pid" -o command= 2>/dev/null | grep -q "stripe listen"; then \
			echo "Stopping stripe listen (pid $$pid)"; kill "$$pid" 2>/dev/null || true; \
			i=0; while [ $$i -lt 20 ] && ps -p "$$pid" >/dev/null 2>&1; do sleep 0.5; i=$$((i+1)); done; \
			if ps -p "$$pid" >/dev/null 2>&1; then kill -9 "$$pid" 2>/dev/null || true; sleep 0.5; fi; \
		fi; \
		: > $(E2E_STRIPE_PID); \
	fi

# Playwright suite with a mass-skip guard: journey specs self-skip when the
# backend probe fails, so a wedged backend yields exit 0 with hundreds of
# skips (false green). Warn loudly, don't fail — partial runs (--grep) skip
# legitimately. `make test-e2e` remains the raw, guard-free run.
e2e-run:
	@pnpm playwright test 2>&1 | tee .e2e.output; \
	exit_code=$${PIPESTATUS[0]}; \
	skipped=$$(grep -oE '[0-9]+ skipped' .e2e.output | tail -1 | grep -oE '[0-9]+' || true); \
	if [ -n "$$skipped" ] && [ "$$skipped" -gt 10 ]; then \
		echo ""; \
		echo "⚠️⚠️⚠️  $$skipped tests SKIPPED — possible mass-skip FALSE GREEN (exit code $$exit_code)."; \
		echo "Journey specs self-skip when the backend probe fails. Verify the backend"; \
		echo "is healthy (make e2e-setup) before trusting this result."; \
	fi; \
	exit $$exit_code

# The whole thing: backend up + reseeded, then the suite.
e2e: e2e-setup
	$(MAKE) e2e-run

# Stop the stripe listen forwarder and the daemonized backend. The docker
# stack (postgres/redis/mailpit/pgbouncer) stays up — it's the shared dev
# environment.
e2e-teardown:
	$(MAKE) e2e-stripe-stop
	$(MAKE) -C $(BACKEND_DIR) stop-e2e

# ─────────────────────────────────────────────
# API client
# ─────────────────────────────────────────────

generate-api:
	pnpm generate:api

# ─────────────────────────────────────────────
# Version management
# ─────────────────────────────────────────────

bump-version:
	@current=$$(node -p "require('./package.json').version"); \
	major=$$(echo $$current | cut -d. -f1); \
	minor=$$(echo $$current | cut -d. -f2); \
	patch=$$(echo $$current | cut -d. -f3); \
	new_patch=$$((patch + 1)); \
	new_version="$$major.$$minor.$$new_patch"; \
	node -e "const pkg = require('./package.json'); pkg.version = '$$new_version'; require('fs').writeFileSync('package.json', JSON.stringify(pkg, null, '\t') + '\n')"; \
	echo "New version: $$new_version"

bump-minor:
	@current=$$(node -p "require('./package.json').version"); \
	major=$$(echo $$current | cut -d. -f1); \
	minor=$$(echo $$current | cut -d. -f2); \
	new_minor=$$((minor + 1)); \
	new_version="$$major.$$new_minor.0"; \
	node -e "const pkg = require('./package.json'); pkg.version = '$$new_version'; require('fs').writeFileSync('package.json', JSON.stringify(pkg, null, '\t') + '\n')"; \
	echo "New version: $$new_version"

release:
	@VERSION=$$(node -p "require('./package.json').version"); \
	echo "Current version: $$VERSION"; \
	read -p "Do you want to create a release v$$VERSION? (y/n): " confirm && if [ "$$confirm" = "y" ]; then \
		gh release create "v$$VERSION" --generate-notes; \
	else \
		echo "Release aborted."; \
	fi
