import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')

test('G2.4.10 HTTP probe is expressly local-only and bounded', async () => {
  const source = await read('scripts/test-g2410-http-outage.ts')
  assert.match(source, /G2410_ALLOW_LOCAL_HTTP_TEST === 'yes'/)
  assert.match(source, /NODE_ENV !== 'production'/)
  assert.match(source, /db\.pathname === '\/kasa_academy_dev'/)
  assert.match(source, /db\.username === 'kasa_dev'/)
  assert.match(source, /local\.has\(origin\.hostname\)/)
  assert.match(source, /G24_ENABLE_LOCAL_RATE_LIMIT === 'yes'/)
  assert.match(source, /i <= 11/)
  assert.match(source, /AbortSignal\.timeout\(15000\)/)
})

test('G2.4.10 failure is tested without modifying databases or adding runtime backdoors', async () => {
  const source = await read('scripts/test-g2410-http-outage.ts')
  const limiter = await read('src/lib/auth-rate-limit.ts')
  assert.match(source, /'unavailable' \|\| mode === 'limited'/)
  assert.match(source, /result\.status, 503/)
  assert.match(source, /result\.status, 429/)
  assert.match(source, /result\.status, 400/)
  assert.match(source, /response\.headers\.get\('retry-after'\)/)
  assert.doesNotMatch(source, /payload\.create\(|payload\.delete\(|sendEmail\(|\bDROP\b|\bTRUNCATE\b|\bALTER\b/i)
  assert.doesNotMatch(limiter, /G2410_ENABLE_LOCAL_FAULT_TEST|G2410_FAULT_TEST_TOKEN/)
})
