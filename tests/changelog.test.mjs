import test from 'node:test'
import assert from 'node:assert/strict'
import { section, stamp } from '../scripts/changelog.mjs'

const text = `# Changelog

## [Unreleased]

### Added

- Something new. It costs $1.

## [0.1.0] - 2026-01-01

First.

[Unreleased]: https://example.com/kiln/compare/v0.1.0...HEAD
[0.1.0]: https://example.com/kiln/releases/tag/v0.1.0
`

test('a release takes over what was unreleased', () => {
  const next = stamp(text, '0.2.0', '2026-02-03')
  assert.match(next, /^## \[0\.2\.0\] - 2026-02-03$/m)
  assert.equal(section(next, 'Unreleased'), '')
  assert.equal(section(next, '0.2.0'), '### Added\n\n- Something new. It costs $1.')
  assert.equal(section(next, '0.1.0'), 'First.')
  assert.ok(next.includes('[Unreleased]: https://example.com/kiln/compare/v0.2.0...HEAD\n'))
  assert.ok(next.includes('[0.2.0]: https://example.com/kiln/releases/tag/v0.2.0\n'))
})

test('there is no release without changes, and no text for an unknown version', () => {
  assert.throws(() => stamp(stamp(text, '0.2.0', '2026-02-03'), '0.3.0', '2026-02-04'), /nothing/)
  assert.throws(() => section(text, '0.1'), /no section/)
})
