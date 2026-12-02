# G2.4.10 — Rate limiter outage classification (development-only)

**Status:** maintainer reports **ALL PASS** for G2.4.10 TypeScript and regression/smoke tests (2026-12-02). Actual localhost HTTP 503/429 probe added; **functional run pending**. No main merge, deployment, email, migration or paid service.

## Fault found

The existing shared PostgreSQL counter already failed closed when credentials/configuration were unsafe or queries failed. However, both an exceeded attempt threshold and a counter outage returned `allowed: false` without a reliable reason. Payload's learner auth hook and two local-only API routes therefore responded **429** for a database error. This misrepresented server failure as user abuse.

## Changes

- `AuthLimitDecision` now has a discriminated reason: `allowed`, `limited`, `unavailable`. The existing `allowed` field and `retryAfterSeconds` remain available to previous tests and callers.
- Missing limiter configuration, unsafe environment, invalid identity, missing driver, malformed counter result or SQL exception: **deny with `reason: unavailable`**. Sensitive authentication never bypasses the limiter.
- Only a successfully executed counter that exceeds the configured threshold: **deny with `reason: limited`**.
- Payload learner login / forgot password / reset password hooks: generic HTTP **503** for counter outage; generic HTTP **429** for actual throttling.
- Local-only registration and verification endpoints: **503** for outage; **429** plus bounded `Retry-After` only for actual limit violations.
- Verification UI no longer says a token is invalid when the server responds 503.
- No raw token, account, cookie, secret, or database credentials are logged.

## Testing

Run from the existing G2.4 local branch (not the merged Studio `main`):

```powershell
cd C:\Users\User\kasa-learning-academy
git status --short
git pull --ff-only origin dev/g2-4-auth-security-hardening
.\node_modules\.bin\tsc.cmd --noEmit
node --test tests/g2410-limiter-outage-semantics.test.mjs tests/g24-learner-auth-hook.test.mjs tests/g248-token-url-privacy.test.mjs
npm.cmd run test:smoke
```

If local checkout is on a different branch, **do not switch it blindly or overwrite uncommitted work**; first inspect `git branch --show-current` and worktree status.

The above are regression/source-level tests, **not** proof of HTTP 503 behavior during an actual PostgreSQL outage. A separate, bounded, dedicated-local-DB fault injection and actual HTTP test must be designed and approved before the G2.4.10 functional gate is closed. **Do not stop, rename, drop, truncate, or damage the development database to simulate failure.** Production remains disabled; do not expose new endpoints or signups.

## Remaining blockers

- Actual HTTP fault-injection validation for 503 vs 429, without mutating or disabling live data.
- Trusted upstream network identity and per-network limits.
- Full browser fragment removal check and account-enumeration review.
- Reconcile branch with main only after the security gates are complete.

## G2.4.10 controlled local HTTP functional gate (not yet run)

This gate uses the existing local-only `/api/learner-verify-token` endpoint. It does not change the database, introduce an in-app test backdoor, stop PostgreSQL, or send any email. It sends **invalid disposable tokens only**, so no existing learner is verified. The 429 phase writes **11 hashed security counter increments** for one random identifier in the already-present local table; these expire under the existing counter retention policy. Both phases are capped at 15-second request timeouts.

**Prerequisites:** dedicated `kasa_academy_dev` PostgreSQL database with user `kasa_dev`, `.env.local` retaining normal local `PAYLOAD_SECRET` and distinct `G24_RATE_LIMIT_SECRET`. Do not run this test against public hosting, Neon, or a shared developer database. Use localhost with no other auth tests concurrently.

### Step A — validate source checks

```powershell
cd C:\Users\User\kasa-learning-academy
git status --short
git pull --ff-only origin dev/g2-4-auth-security-hardening
.\node_modules\.bin\tsc.cmd --noEmit
node --test tests/g2410-limiter-outage-semantics.test.mjs tests/g2410-http-probe-guardrails.test.mjs
npm.cmd run test:smoke
```

### Step B — deliberately invalid secret in **server only** (503)

Stop any running Next.js dev instance with Ctrl+C. In **terminal 1**, start a local server with a deliberately invalid security-counter secret. It must override the normal `.env.local` value **in this process only**:

```powershell
cd C:\Users\User\kasa-learning-academy
$env:G24_ENABLE_LOCAL_RATE_LIMIT = 'yes'
$env:G24_RATE_LIMIT_SECRET = 'invalid'
npm.cmd run dev -- --hostname 127.0.0.1 --port 3000
```

In **terminal 2**, run the bounded probe using the normal secret from `.env.local`. Do not paste or print the secret.

```powershell
cd C:\Users\User\kasa-learning-academy
$env:G2410_ALLOW_LOCAL_HTTP_TEST = 'yes'
$env:G24_ENABLE_LOCAL_RATE_LIMIT = 'yes'
try {
  node --env-file=.env.local --import tsx scripts/test-g2410-http-outage.ts unavailable
} finally {
  Remove-Item Env:G2410_ALLOW_LOCAL_HTTP_TEST,Env:G24_ENABLE_LOCAL_RATE_LIMIT -ErrorAction SilentlyContinue
}
```

Expect `PASS: invalid local security configuration fails closed with HTTP 503`. If 429 or 400 appears, do not treat it as pass.

### Step C — restore normal server secret and test real throttling (429)

**Stop terminal 1 server with Ctrl+C**, restore the original server environment **without replacing or printing the secret**, and restart Next.js. `.env.local` supplies the normal secret.

```powershell
Remove-Item Env:G24_RATE_LIMIT_SECRET -ErrorAction SilentlyContinue
$env:G24_ENABLE_LOCAL_RATE_LIMIT = 'yes'
npm.cmd run dev -- --hostname 127.0.0.1 --port 3000
```

In terminal 2, run:

```powershell
$env:G2410_ALLOW_LOCAL_HTTP_TEST = 'yes'
$env:G24_ENABLE_LOCAL_RATE_LIMIT = 'yes'
try {
  node --env-file=.env.local --import tsx scripts/test-g2410-http-outage.ts limited
} finally {
  Remove-Item Env:G2410_ALLOW_LOCAL_HTTP_TEST,Env:G24_ENABLE_LOCAL_RATE_LIMIT -ErrorAction SilentlyContinue
}
```

Expect 10 invalid tokens rejected normally with `HTTP 400`, followed by `HTTP 429` and a valid bounded Retry-After on the 11th request. Never share actual tokens, secrets, or connection URLs. The probe prints only aggregate PASS information.

**Run no other G24 rate-limit tests during these phases.** This test validates HTTP behavior through the local verification route, not all Payload auth endpoints or real network-IP attribution. If it fails, do not adjust database state or weaken security guards. Share only sanitized terminal output.

After the test, stop the test server and remove the temporary `G24_ENABLE_LOCAL_RATE_LIMIT` session flag if appropriate. Public registration stays closed.

## Functional test completion — 2026-12-02

Maintainer reports **ALL PASS** after isolating the HTTP test server's environment from the deliberately invalid limiter-secret phase.

- Source/TypeScript and smoke tests: reported PASS.
- Standalone PostgreSQL limiter with unique disposable `verify-email` identifier: returned `{ "allowed": true, "retryAfterSeconds": 0, "reason": "allowed" }`.
- Localhost deliberately invalid limiter configuration: previously reported HTTP **503 PASS**.
- After restarting the local Next.js server with the valid dedicated-local secret: maintainer reports HTTP **429 phase ALL PASS** (10 invalid token attempts returned 400; 11th returned 429 with bounded `Retry-After`, per test assertions). Exact final terminal output was not pasted, so this is recorded as maintainer-reported, not independently reproduced in the assistant environment.

**Gate conclusion:** G2.4.10 local-only limiter availability/threshold response behavior verified by maintainer. Production failover, authenticated API paths behind deployed proxies, true-browser token-handling, and G2.4.11 trusted client-network attribution are **not** verified. Public signup stays closed. No merged branch or deployment authorized.
