import assert from 'node:assert/strict'
import { appOrigin } from '../../room/origin.mjs'

for (const [input, expected] of [
  ['HTTPS://BOOK.Example.com:443/', 'https://book.example.com'],
  ['https://rent.example.org:8443', 'https://rent.example.org:8443'],
  ['https://[2001:db8::1]:9443/', 'https://[2001:db8::1]:9443'],
  ['https://192.0.2.8', 'https://192.0.2.8'],
])
  assert.equal(appOrigin(input), expected)
for (const input of [
  undefined,
  '',
  'http://book.example.com',
  'http://localhost:3000',
  'https://user:password@example.org',
  'https://@example.org',
  'https://example.org/path',
  'https://example.org/a/..',
  'https://example.org//',
  'https://example.org?',
  'https://example.org/#',
  'https://example.org:0',
  'https://example.org:65536',
  'https://example.org:',
  'https://127.1',
  'https://.example.org',
  'https://a..example.org',
  'https://-a.example.org',
  'https://example.org\n',
  'https://example.org\\other',
  'https://example.org"',
  'https://$HOME',
])
  assert.throws(() => appOrigin(input))
assert.equal(
  appOrigin('http://localhost:3000', { localTest: true }),
  'http://localhost:3000',
)
assert.throws(() => appOrigin('http://example.org', { localTest: true }))
console.log('Origin validation OK')
