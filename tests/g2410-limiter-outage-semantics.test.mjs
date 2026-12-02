import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8')

test('G2.4.10 limiter returns typed allowed, limited and unavailable decisions', async () => {
  const limiter = await read('src/lib/auth-rate-limit.ts')
  assert.match(limiter, /reason: 'allowed'/)
  assert.match(limiter, /reason: 'limited'/)
  assert.match(limiter, /reason: 'unavailable'/)
  assert.match(limiter, /const deny: AuthLimitDecision = \{ allowed: false, retryAfterSeconds: 60, reason: 'unavailable' \}/)
  assert.match(limiter, /if \(!db\) return deny/)
  assert.match(limiter, /catch \{[\s\S]*?return deny/)
  assert.match(limiter, /Number\(record\.attempts\) > bucketMax/)
  assert.match(limiter, /if \(permitted\) return \{ allowed: true/)
  assert.match(limiter, /return \{ allowed: false, retryAfterSeconds:[^\n]+reason: 'limited' \}/)
})

test('learner auth hook rejects DB failures with 503 and throttling with 429', async () => {
  const hook = await read('src/collections/Learners.ts')
  assert.match(hook, /const decision = await checkLocalAuthRateLimit\(\{ purpose, account \}\)/)
  assert.match(hook, /if \(!decision\.allowed\) \{\s*if \(decision\.reason === 'unavailable'\)/)
  assert.match(hook, /new APIError\('Authentication temporarily unavailable\.', 503\)/)
  assert.match(hook, /new APIError\('Too many requests\. Please try again later\.', 429\)/)
})

test('registration distinguishes backend outage and a retryable exceeded limit before writes', async () => {
  const route = await read('src/app/api/learner-registration/route.ts')
  const rate = route.indexOf("await checkLocalAuthRateLimit({ purpose: 'signup', account: email })")
  const write = route.indexOf('await payload.create(')
  assert.ok(rate !== -1 && write > rate)
  assert.match(route, /decision\.reason === 'unavailable'/)
  assert.match(route, /'Registration temporarily unavailable\.' \}, \{ status: 503 \}/)
  assert.match(route, /status: 429, headers: \{ 'Retry-After': String\(decision\.retryAfterSeconds\) \}/)
  assert.doesNotMatch(route, /x-forwarded-for|x-real-ip/i)
})

test('local verification distinguishes backend outage and real token throttling', async () => {
  const route = await read('src/app/api/learner-verify-token/route.ts')
  const check = route.indexOf("await checkLocalAuthRateLimit({ purpose: 'verify-email', account: token })")
  const verify = route.indexOf('await payload.verifyEmail(')
  assert.ok(check !== -1 && verify > check)
  assert.match(route, /decision\.reason === 'unavailable'/)
  assert.match(route, /'Verification temporarily unavailable\.' \}, \{ status: 503 \}/)
  assert.match(route, /status: 429, headers: \{ 'Retry-After': String\(decision\.retryAfterSeconds\) \}/)
  assert.doesNotMatch(route, /console\.(log|warn|error)/)
})

test('verification UI explains infrastructure outage without claiming a bad token', async () => {
  const ui = await read('src/components/LearnerAccount.tsx')
  assert.match(ui, /response\.status === 503 \? 'Email verification is temporarily unavailable/)
  assert.match(ui, /response\.status === 429 \? 'Too many verification attempts/)
  assert.match(ui, /'This verification link is invalid or expired\.'/)
})
