# E2E Test Suite

Journey-based Playwright suite derived from `revel-backend/USER_JOURNEYS.md`.
Design: `docs/superpowers/specs/2026-07-10-e2e-test-suite-design.md` (local-only; full copy on issue #28).

## Environment contract

Journey specs run against a real local stack and **self-skip politely** (probe of
`GET /api/version`) when it's absent. Regression specs (`regression/`) need only
the built frontend.

| Dependency | Where | Notes |
| --- | --- | --- |
| Backend | `http://localhost:8000` | `make e2e-setup` (this repo) migrates the backend DB (the backend's `e2e-seed` runs `migrate` itself), reseeds it and starts it — or manually: `make run-e2e` in `revel-backend` (gunicorn + PgBouncer; plain `make run` exhausts Postgres connections at 4 workers) |
| Reset | `uv run python src/manage.py reset_events --no-input && make seed && make bootstrap-tests` (backend repo) | Included in `make e2e-setup` — or manually: run before a full suite for determinism. Order matters: `reset_events` already re-runs `bootstrap_events` (a following `make bootstrap` fails on duplicates), and `seed` must run **before** `bootstrap-tests` — the seeder's payment/quantity sweeps are global, so seeding last would mutate the test fixtures (e.g. randomly refunding the sold-out event's tickets). The showcase seed (`make seed`) is required by the Teatro Grande specs (`getSeededBestAvailableEvent`).<br>**`reset_db → make bootstrap → make seed` is the WRONG order** and the way this has actually gone wrong: `make bootstrap` chains `bootstrap_test_events`, so a later `make seed` reaches those fixtures. `TicketSeeder._create_payments` selects `Ticket.objects.filter(tier__payment_method=ONLINE, payment__isnull=True)` with no scope at all and rolls some of them REFUNDED → ticket CANCELLED (`cancellation_source=stripe_dashboard`) + `tier.quantity_sold` decremented. Repairing a fixture after that takes BOTH halves — the `Ticket.status` rows *and* the denormalized counter |
| Celery | inline/eager | Questionnaire auto-eval, exports, etc. complete synchronously |
| Mailpit | `http://localhost:8025` | Captures all outbound email; override with `E2E_MAILPIT_URL` |
| Keycloak | `http://localhost:8080` (realm `revel`, admin `admin`/`admin`) | OIDC login journeys; started by `make e2e-setup` via the backend compose overlay (backend PR #920). Specs self-skip when `/api/version` lists no `keycloak` provider. Override with `E2E_KEYCLOAK_URL` |
| OAuth provider | backend `.env`: `OIDC_SIGNING_KEY_PATH` + `OAUTH_ISSUER=http://localhost:8000` | The `j28-oauth` journeys (14 tests across both projects) self-skip when `/api/version` reports `features.oauth_provider: false`. `OAUTH_ISSUER` must equal `API_URL` exactly (`localhost`, not `127.0.0.1`), or tokens are bound to another resource and a repeat request is not auto-approved as a prior grant |
| Stripe | `stripe listen` forwarding to the backend | Started by `make e2e-setup` (`make e2e-stripe-start`: `stripe listen --forward-to localhost:8000/api/stripe/webhook`, pid/log at `.e2e-stripe.*`) and stopped by `make e2e-teardown`. It needs a logged-in Stripe CLI (`stripe login`; the test-mode key expires after ~90 days) whose `stripe listen --print-secret` equals the backend's `STRIPE_WEBHOOK_SECRET`; setup only warns when one of these is missing (it reads the backend secret from the environment first, then from `revel-backend/.env`). A `stripe listen` that you started by hand makes setup stop with an error (`make e2e-stripe-check`): a second forwarder would deliver every webhook twice, and its socket to :8000 blocks the backend's `stop-e2e`. To keep your own forwarder, opt out with `E2E_STRIPE=0` (by hand: `make run-stripe` in `revel-backend`). Backend `.env` also needs `CONNECTED_TEST_STRIPE_ID` **at bootstrap time**, or online checkout fails.<br>Without the forwarder the 12 Stripe specs **fail** (never skip — see below), and since #919 they fail *fast*: once two distinct webhook waits expire with nothing delivered, the rest of the run aborts in milliseconds instead of burning 90–150s each. Measured cost of the old behaviour: 36.5m without the forwarder vs 12.2m with it |
| Email webhook | backend `EMAIL_WEBHOOK_SECRET=e2e-webhook-secret` | Set on the E2E daemon by `make e2e-setup` (backend `E2E_GUNICORN`, revel-backend#1045). `suppressed-address.spec.ts` posts fake provider events with it. With no secret (older backend), the webhook 404s and the spec self-skips (+4 skips over both projects). A *different* secret (401) fails loudly |
| Custom domains (admin) | backend `bootstrap_test_events` under `DEBUG`; admin endpoints from revel-backend #1162 | `j30-custom-domains/custom-domain-admin.spec.ts` runs on the platform host (no tenant mode). Fixtures: `domain-setup-org` (custom domains enabled, no domain; owner `tenant.owner@example.com`, persona `tenantOwner`), `tenant-test-org` (active `tenant.localhost`), `eligibility-test-org` (feature off; owner `testAdmin`). The spec connects a unique `setup-<id>.localhost` (accepted under `DEBUG`, no Cloudflare call) and deletes it afterwards, so it is re-runnable. **Self-skips** when `domain-setup-org` is missing or the admin endpoint 404s; desktop `chromium` only. |
| Frontend | `http://localhost:5173` | Started by Playwright (`pnpm build && pnpm preview`) with `PUBLIC_API_URL=http://localhost:8000` |
| Custom domains (tenant) | backend `bootstrap_test_events` under `DEBUG` (revel-backend #1161); `PLATFORM_HOSTS` + `PUBLIC_CUSTOM_DOMAIN_URL_TEMPLATE` on the frontend | `j30-custom-domains` serves two dedicated fixtures owned by `tenant.owner@example.com` (persona `tenantOwner`): `tenant-test-org` on `tenant.localhost` (events `tenant-rsvp-event`, `tenant-free-ticket-event`; brand #B0306A / #2E86DE) and `tenant-paid-org` on `paid.localhost` (event `tenant-paid-event`, 10.00 EUR, platform Stripe account). The shared fixtures carry no domains. **Probe:** `GET /api/organizations/by-domain/<host>` must be 200, and for the tenant-mode specs the frontend must render that org for `Host: <host>`; otherwise the specs **self-skip** with the reason. `playwright.config.ts` passes `PLATFORM_HOSTS=localhost`, `PLATFORM_ORIGIN=http://localhost:5173` and `PUBLIC_CUSTOM_DOMAIN_URL_TEMPLATE=http://{hostname}:5173` to the web server (override via env), so platform links and canonical 301s land on the served tenant host (`http://tenant.localhost:5173/...`) and can be followed; `localhost` is always a platform host, so no other spec changes behaviour. Chromium resolves `*.localhost` natively, so **desktop `chromium` only** (the config `testIgnore`s the directory on `mobile-chrome`; Firefox/WebKit never run journeys). A server reused via `reuseExistingServer` must itself have been started with those env vars. `session-revocation.spec.ts` uses its own fixture, `tenant-revoke-org` on `revoke.localhost` (same owner): it flips that org's `custom_domain_enabled` kill switch in the real Django admin (superuser `admin@revel.io` from the seed, override with `E2E_SUPERUSER_EMAIL`/`E2E_SUPERUSER_PASSWORD`), which would take a shared fixture host down for the specs running in parallel. The paid-checkout specs also need the Stripe row above; the return-to-tenant-host test is `test.fixme` until backend #1153, `account-return.spec.ts` covers account-email flows (password reset, registration verify) started on a tenant host (the emailed link stays on the platform with `return_host`, and the user returns to the tenant login afterwards; needs backend #1173), and the brand-colour test until `brand_theme` is applied app-wide |
| Custom domain URL template (backend) | `CUSTOM_DOMAIN_URL_TEMPLATE='http://{hostname}:5173'` | Set automatically by the backend's `make run-e2e` / `make run-e2e-daemon`. Must stay in step with `PUBLIC_CUSTOM_DOMAIN_URL_TEMPLATE` (`playwright.config.ts`) so tenant-host email links reach the E2E frontend instead of `https://tenant.localhost/...` (`ERR_CONNECTION_REFUSED`, `j30-custom-domains/seated-guest.spec.ts`) |

## Checkbox journeys (`j34-checkboxes`, #1610)

Organizer-defined checkboxes on an event and a ticket tier. Each test makes its own event through
the API. It needs the persona `owner`, Mailpit (guest confirmation) and a backend with be#2071:
an older backend **fails** these specs, it does not skip them. Only `online-payment.spec.ts` needs
Stripe (the row above: `stripe listen` and the connected test account). It runs on `chromium` only,
so it adds 3 skips on `mobile-chrome`.

Set `E2E_SCREENSHOT_DIR` to save a full-page picture of each step (off by default; do not commit
them):

```bash
E2E_SCREENSHOT_DIR=/tmp/checkbox-shots pnpm test:e2e tests/e2e/journeys/j34-checkboxes
```

The files are `<number>-<name>.desktop.png` or `.mobile.png`; a retry adds `.retry1`. A `-b` file
shows the lower part of a dialog that scrolls. The numbers keep the journey order:

| Numbers | Journey |
| --- | --- |
| 01-09 | organizer sets the boxes (`organizer.spec.ts`) |
| 10-19 | account checkout (`account-checkout.spec.ts`) |
| 20-29 | guest checkout, long text at 320 px (`guest-checkout.spec.ts`) |
| 30-39 | RSVP "yes" on an event without tickets, account and guest (`rsvp.spec.ts`) |
| 40-49 | a text changes during checkout |
| 50-59 | links in a text |
| 60-69 | series pass with the boxes of all its events and ticket types (`series-pass.spec.ts`) |
| 70-79 | staff read the stored answers of a ticket, an RSVP and a register entry (`staff-answers.spec.ts`) |
| 80-89 | no boxes |
| 90-99 | online payment that the buyer leaves and resumes (`online-payment.spec.ts`) |

## Day membership journeys (`j35-day-members`, #1611)

A buyer buys day-membership tickets for other people. Each test makes its own organization, event
and buyer (one test uses the seed organization, see below). It needs Mailpit and a backend with be#2071 and be#2072: an older backend **fails**
these specs, it does not skip them. The other tiers are free.

- `files-and-cancellation.spec.ts` reads the PDF with `uv` and pypdf in the same backend checkout,
  and the Apple pass with `unzip`. The Apple pass is checked only when the backend has certificates.
- `clean-up.spec.ts` runs `erase_day_members --event <id> --ignore-retention` with `uv` in the
  backend checkout. `E2E_BACKEND_DIR` names the folder (default `../revel-backend`, as in the
  Makefile). It must use the database of the running backend.
- The persons' addresses have no `+tag` (`isolatedEmail()`), because the backend drops tags when
  it counts the emails to one address (3 in 24 h).
- Page objects and arrange helpers are in `support/day-members.ts`.
- The test of the locked people (`checkout.spec.ts`) sells an online ticket, so it uses the seed
  organization that is connected to Stripe. It makes no payment and needs no `stripe listen`.

`E2E_SCREENSHOT_DIR` works as for `j34-checkboxes`; the emails are pictured too:

| Numbers | Journey |
| --- | --- |
| 01-09 | organizer: limit and notice, questionnaire event (`organizer.spec.ts`) |
| 10-29 | checkout with and without a login, emails, locked people (`checkout.spec.ts`) |
| 30-39 | person's page, delete (`person-page.spec.ts`) |
| 40-49 | ticket files, cancelled ticket and event (`files-and-cancellation.spec.ts`) |
| 50-69 | check-in by own code and buyer's copy, refused and banned person (`check-in.spec.ts`) |
| 70-79 | clean-up (`clean-up.spec.ts`) |

## Running

```bash
make e2e                           # backend up + reseeded, then everything
make e2e-setup && make e2e-run     # …as two halves; make e2e-teardown stops the backend
pnpm test:e2e                      # everything
pnpm test:e2e --grep @p0           # one tier (@p0–@p3)
pnpm test:e2e --project=chromium   # desktop journeys only
pnpm test:e2e tests/e2e/regression # CSP/FOUC/failed-chunk guards (no backend needed)
```

The suite is type-checked against its own `tests/e2e/tsconfig.json`, because the app's
config does not cover it: `make types-e2e` (part of `make check`, and a CI step). Playwright
itself does not type-check.

## Layout

- `journeys/jNN-*/` — one directory per USER_JOURNEYS.md journey; specs import
  `{ test, expect }` from `../../support/fixtures` and tag describes `@p0`–`@p3`.
- `regression/` — CSP, dark-mode-FOUC and failed-chunk guards; full 5-browser matrix; plain
  `@playwright/test`.
- `support/` — personas, backend arrange client (`api.ts`, `factories.ts`),
  Mailpit + Stripe helpers, backend probe.

## Conventions

- **Personas** (`support/personas.ts`) map to `make bootstrap` users (password
  `password123`). Use the `asOwner`/`asMember`/… fixtures for an authenticated
  page — each performs its own API login so every context holds a private
  token pair. Destructive account flows register throwaway users instead.
- **Never share a session between contexts** (e.g. via storageState files):
  the client bootstrap ROTATES the refresh token and blacklists the old one,
  so parallel contexts sharing a pair silently log each other out. Tests that
  explicitly log out should own their session via a UI login (see
  `j03-account/login-logout.spec.ts`).
- **Arrange via API, assert via UI**: set up state with `support/api.ts` /
  factories; only the journey under test goes through the UI.
- **Unique names**: anything a test creates uses `uniqueName()`/`uniqueEmail()`
  so parallel workers and repeated runs never collide. Tests don't clean up —
  the reset command above restores determinism.
- **Suppressing an address? Use `isolatedEmail()`**: email suppression
  (provider bounce/complaint webhook, invitation opt-out) is keyed by the
  normalized address, and normalization strips `+tags`. Suppressing any
  `uniqueEmail()` address (`e2e+…@example.com`) suppresses `e2e@example.com`,
  which is every E2E mailbox. Other suites' mail then silently stops, and the
  row survives reseeds. `isolatedEmail()` has no `+tag`. If it happens anyway,
  delete the `EmailSuppression` row for `e2e@example.com` in the backend shell.
- **Suppression specs need the webhook secret**: the E2E daemon accepts
  provider events on `/api/email-events/brevo` with the fixed secret
  `e2e-webhook-secret` (`EMAIL_WEBHOOK_SECRET` in the backend's `E2E_GUNICORN`,
  revel-backend#1045). If a backend lacks it (404), `suppressed-address.spec.ts`
  skips. A different secret (401) fails.
- **Invitation-cap spec assumes the default cap**: `invitation-cap.spec.ts`
  sends 201 new addresses to trip `PENDING_INVITATION_DAILY_CAP` (default 200,
  per organization per UTC day, counted in Redis, which survives reseeds).
  The E2E backend must not override it. Each run uses a fresh organization, so
  it has its own budget.
- **Selectors**: `getByRole`/`getByLabel` first (the app is WCAG AA —
  semantics identify elements); `data-testid` only as a last resort.
- **Email**: assert through `support/mailpit.ts` with a unique recipient; never
  "the latest message".
- **Stripe webhooks fail, they never skip** (#919). Anything that can only
  arrive through the `stripe listen` forwarder is awaited with
  `expectWebhookEffect()` from `support/stripe.ts` (same `toPass` polling and
  the same timeout as before), and tests whose arrange drives hosted checkout
  open with `requireStripeWebhooks()`. `stripe listen` binds no local port, so
  there is nothing to probe up front: the verdict is the forwarder's *effect*.
  A webhook-only wait that burns its whole budget with no delivery anywhere in
  the run files an expiry record keyed by its `description` and **rethrows its
  own assertion error untouched**, with the forwarder attached as a report
  annotation — one expiry cannot tell a missing forwarder apart from a UI
  regression on that surface, so it never rules out the run on its own. Once
  **two distinct** effects have expired that way, the run is ruled out and every
  later Stripe test aborts immediately, listing both expiries and offering the
  forwarder as the leading hypothesis. The first delivery writes a `delivered`
  marker, after which the guard is inert for the rest of the run — later
  failures surface their own assertion errors, untouched. Markers are created
  with `wx` (never overwritten), so parallel workers cannot clobber the first
  diagnostic, and they live in the OS temp dir keyed by `E2E_RUN_ID` (planted by
  `support/global-setup.ts`) because Playwright spawns a **fresh worker process
  after every failure**, so the per-worker caching `support/skip.ts` uses would
  be discarded exactly when it matters. Corroboration is not proof: the backend
  logs inbound events in `StripeWebhookEvent` but exposes it only through the
  Django admin, so a staff/debug read route is what a directly *observed*
  forwarder verdict would need. Deliberately not a skip — the payment paths are
  the last coverage we can afford to lose silently, and the healthy skip
  baseline is **9**, all on mobile-chrome: 6 desktop-only `isMobile` skips
  (3 of them in `j34-checkboxes/online-payment.spec.ts`),
  the 2 chromium-only single-use referral-invite tests, and the chromium-only
  Stripe Connect onboarding test (each run creates a real Stripe test account).
  `j22 invoicing-mode` adds one more only when live VIES is down.
  `j15 suppressed-address` adds 4 (2 tests × 2 projects) only on a backend
  older than revel-backend#1045, which lacks the email webhook secret.
- **Check-in**: use the QR scanner modal's manual-entry path (no camera in CI).
