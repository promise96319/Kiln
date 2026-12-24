import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isSide, matcher, plainWords } from '../src/shared/filter.mjs'
import { grep, search } from '../src/main/files.mjs'

const files = [
  'src/main/files.mjs',
  'src/renderer/Files.tsx',
  'src/a[1].ts',
  'tests/files.test.mjs',
  'docs/src/guide.md',
  'README.md',
]
const left = (term) => files.filter(matcher(term)).map((f) => files.indexOf(f))

test('words: a space asks for both, a comma for either, and ! leaves out', () => {
  assert.deepEqual(left(''), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(left('FILES'), [0, 1, 3])
  assert.deepEqual(left('src/ ftsx'), [1])
  assert.deepEqual(left('files !test'), [0, 1])
  assert.deepEqual(left('readme, main'), [0, 5])
  assert.deepEqual(left('src main, readme !docs'), [0, 5])
  assert.deepEqual(left('！test，！docs'), [0, 1, 2, 5])
  // Half typed, it leaves nothing out yet.
  assert.deepEqual(left('!'), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(left('files, '), [0, 1, 3])
})
test('patterns', () => {
  assert.deepEqual(left('*.md'), [4, 5])
  assert.deepEqual(left('*.MD, *.tsx'), [1, 4, 5])
  assert.deepEqual(left('*.{tsx,md}'), [1, 4, 5])
  assert.deepEqual(left('src/**'), [0, 1, 2, 4])
  assert.deepEqual(left('./src/**'), [0, 1, 2])
  assert.deepEqual(left('./*'), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(left('./*.md'), [5])
  assert.deepEqual(left('src/**/*.ts*'), [1, 2])
  assert.deepEqual(left('src/*.ts'), [2])
  assert.deepEqual(left('*.t?x'), [1])
  assert.deepEqual(left('[fr]*.m[!j]*'), [5])
  assert.deepEqual(left('src/** !*.{ts,tsx}'), [0, 4])
  // The dot is a dot, and what is not a pattern yet does no harm.
  assert.deepEqual(files.filter(matcher('*.s')), [])
  for (const term of ['*.{ts', '{', '[', '*[z-a]', '**', '*.{a,{b,c}', '(*'])
    assert.doesNotThrow(() => left(term), term)
  assert.deepEqual(plainWords('main *.ts, docs !old'), ['main', 'docs'])
})
test('tests and generated files are told from the rest', () => {
  const side = [
    ...[
      'src/a.test.ts',
      'a_test.go',
      'tests/frame.mjs',
      'pkg/__tests__/a.js',
      'test_a.py',
      'src/FooTest.java',
    ],
    ...[
      'package-lock.json',
      'yarn.lock',
      'dist/a.js',
      'a.min.css',
      'api.pb.go',
      'src/api.gen.ts',
      'a.snap',
    ],
  ]
  const own = [
    ...['src/latest.ts', 'src/contest.py', 'src/Fastest.java', 'build/make.mjs', 'vendor/own.c'],
    ...[
      'src/testing.ts',
      'package.json',
      'src/lock.ts',
      'docs/generated.md',
      'src/map.ts',
      'sitemap.xml',
    ],
  ]
  assert.deepEqual(
    side.filter((f) => !isSide(f)),
    [],
  )
  assert.deepEqual(own.filter(isSide), [])
})
test('the project is searched with the same filters', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'kiln-filter-'))
  try {
    for (const file of ['src/a.ts', 'src/a.test.ts', 'src/deep/b.ts', 'a.md']) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true })
      await writeFile(path.join(root, file), 'needle\n')
    }
    const found = async (term) => (await search(root, term)).map((f) => f.path)
    assert.deepEqual(await found('src/**, !*.test.ts'), ['src/a.ts', 'src/deep/b.ts'])
    assert.deepEqual(await found('*.md'), ['a.md'])
    assert.deepEqual(await found('srca'), [])
    assert.ok((await found('src')).includes('src'))
    const inside = async (within) =>
      (await grep(root, 'needle', { within })).files.map((f) => f.path).sort()
    assert.equal((await inside('')).length, 4)
    assert.deepEqual(await inside('src/*.ts !test'), ['src/a.ts'])
  } finally {
    await rm(root, { recursive: true })
  }
})
