# G2.4.10 — Rate limiter outage classification (development-only)

**Status:** source changes and regression checks committed to `dev/g2-4-auth-security-hardening`; **maintainer TypeScript/smoke validation pending**. No main merge, deployment, email, migration or paid service.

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
