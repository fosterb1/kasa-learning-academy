/**
 * G2.4.10 local-only HTTP response classification.
 *
 * Run against an explicitly managed localhost dev server in two separate modes.
 * No database outage or mutation, no valid token, learner account or email.
 * The 'unavailable' mode tests an invalid counter secret in the SERVER process;
 * 'limited' mode tests real local PostgreSQL counter increments for one fake token.
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

const db = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid')
const origin = new URL(process.env.G2410_TEST_ORIGIN || 'http://127.0.0.1:3000')
const local = new Set(['localhost', '127.0.0.1', '[::1]'])
const mode = process.argv[2]
assert(process.env.NODE_ENV !== 'production', 'Production mode denied')
assert(process.env.G2410_ALLOW_LOCAL_HTTP_TEST === 'yes', 'Explicit approval required')
assert(local.has(db.hostname) && db.pathname === '/kasa_academy_dev' &&
  db.username === 'kasa_dev', 'Dedicated local DB required')
assert(origin.protocol === 'http:' && local.has(origin.hostname) &&
  ['3000','3001'].includes(origin.port) && origin.pathname === '/' &&
  !origin.search && !origin.hash && !origin.username && !origin.password,
  'Only local Next.js ports 3000/3001 are permitted')
assert(mode === 'unavailable' || mode === 'limited', 'Choose unavailable or limited')
assert(process.env.G24_ENABLE_LOCAL_RATE_LIMIT === 'yes', 'Local rate limit must be enabled')
assert(process.env.PAYLOAD_SECRET && process.env.PAYLOAD_SECRET.length >= 32,
  'Dedicated local Payload secret required')

if (mode === 'limited') {
  assert(process.env.G24_RATE_LIMIT_SECRET &&
    process.env.G24_RATE_LIMIT_SECRET.length >= 32 &&
    process.env.G24_RATE_LIMIT_SECRET !== process.env.PAYLOAD_SECRET,
    'Real local limiter secret required for 429 test')
}

const endpoint = new URL('/api/learner-verify-token', origin)
const token = 'g2410-invalid-' + randomBytes(20).toString('hex')
async function probe() {
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      origin: origin.origin,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(15000),
  })
  // Deliberately don't print token, full HTTP URL, headers or response body.
  const raw = await response.text()
  assert(raw.length < 4096, 'Unexpectedly large response')
  assert(!raw.includes(token), 'SECURITY FAILURE: token reflected in response')
  const retry = response.headers.get('retry-after')
  return { status: response.status, retry }
}

if (mode === 'unavailable') {
  const result = await probe()
  assert.equal(result.status, 503,
    'Expected 503; confirm the SERVER has G24_RATE_LIMIT_SECRET=invalid and rate limiter enabled')
  assert.equal(result.retry, null, 'Outage response must not claim a rate-limit retry window')
  console.log('PASS: invalid local security configuration fails closed with HTTP 503')
} else {
  for (let i = 1; i <= 11; i++) {
    const result = await probe()
    if (i <= 10) {
      assert.equal(result.status, 400,
        `Unexpected result at attempt ${i}; use a fresh local limiter window and no other concurrent tests`)
    } else {
      assert.equal(result.status, 429,
        'Counter threshold exceeded without HTTP 429')
      assert(result.retry && /^\d+$/.test(result.retry) &&
        Number(result.retry) >= 1 && Number(result.retry) <= 3600,
        'Real 429 should include bounded Retry-After')
    }
  }
  console.log('PASS: 10 invalid token attempts rejected normally (HTTP 400)')
  console.log('PASS: 11th attempt rate-limited (HTTP 429, bounded Retry-After)')
}
console.log('G2.4.10 LOCAL HTTP RESPONSE CLASSIFICATION: PASS (' + mode + ')')
