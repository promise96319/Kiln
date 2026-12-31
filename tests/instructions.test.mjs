import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Instructions } from '../src/main/instructions.mjs'
import { setLanguage } from '../src/shared/i18n.mjs'
setLanguage('zh')

const setup = async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kiln-instructions-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const kept = {}
  const store = { get: (key) => kept[key], set: (key, v) => (kept[key] = structuredClone(v)) }
  const folder = path.join(dir, 'instructions')
  const it = new Instructions(folder, store)
  const make = async (name, text) => {
    const made = await it.create()
    await it.rename(made.name, name)
    await it.write(name, text, '')
  }
  return { it, folder, make, kept }
}

test('instructions are plain files, and a project gets those it picked and those for all', async (t) => {
  const { it, folder, make } = await setup(t)
  assert.deepEqual(await it.list(), [])
  assert.equal(await it.text('/a'), '')
  await make('服务器', '用密钥登录\n')
  await make('GitLab', '用 glab')
  await make('空的', '  ')
  assert.equal(await readFile(path.join(folder, '服务器.md'), 'utf8'), '用密钥登录\n')
  await it.use('服务器', '/a', true)
  await it.use('空的', '/a', true)
  await it.use('GitLab', undefined, true)
  const file = (name) => path.join(folder, name + '.md')
  const gitlab = `Contents of ${file('GitLab')} (the user's own instructions):\n\n用 glab`
  const server = `Contents of ${file('服务器')} (the user's own instructions):\n\n用密钥登录`
  assert.equal(await it.text('/b'), gitlab)
  assert.equal(await it.text(''), gitlab)
  assert.deepEqual(new Set((await it.text('/a')).split(/\n\n(?=Contents)/)), new Set([gitlab, server]))
  // Picking one twice keeps it once; outside any project is a place of its own.
  await it.use('服务器', '/a', true)
  await it.use('服务器', '', true)
  const found = (await it.list()).find((i) => i.name === '服务器')
  assert.deepEqual([found.all, found.projects.toSorted()], [false, ['', '/a']])
  await it.use('GitLab', undefined, false)
  assert.equal(await it.text('/b'), '')
})

test('a renamed instruction stays picked, and a deleted one does not come back with its name', async (t) => {
  const { it, make, kept } = await setup(t)
  await make('one', '1')
  await make('two', '2')
  await it.use('one', '/a', true)
  await assert.rejects(it.rename('one', 'Two'), /同名/)
  for (const bad of ['', ' ', '../up', 'a/b', '.hidden', 'x'.repeat(81)])
    await assert.rejects(it.rename('one', bad), /指令名称/)
  // Only the case changes: the same file on some systems.
  assert.equal((await it.rename('one', 'ONE')).name, 'ONE')
  await it.rename('ONE', 'three')
  assert.match(await it.text('/a'), /three\.md.*\n\n1$/)
  const gone = []
  await it.remove('three', async (file) => {
    gone.push(path.basename(file))
    await rm(file)
  })
  assert.deepEqual(gone, ['three.md'])
  assert.deepEqual(kept.instructions, { all: [], projects: {} })
  await make('three', 'new')
  assert.equal(await it.text('/a'), '')
})

test('a change made elsewhere is not written over, and other files are left alone', async (t) => {
  const { it, folder, make } = await setup(t)
  await make('one', 'mine')
  await writeFile(path.join(folder, 'one.md'), 'theirs')
  await assert.rejects(it.write('one', 'mine again', 'mine'), /别处改过/)
  assert.equal(await readFile(path.join(folder, 'one.md'), 'utf8'), 'theirs')
  await it.write('one', 'settled', 'theirs')
  await writeFile(path.join(folder, 'added.md'), 'by hand')
  await writeFile(path.join(folder, '.DS_Store'), '')
  await writeFile(path.join(folder, 'notes.txt'), '')
  assert.deepEqual(
    (await it.list()).map((i) => i.name),
    ['added', 'one'],
  )
  assert.equal((await it.create()).name, '新指令')
  assert.equal((await it.create()).name, '新指令 2')
  assert.equal((await readdir(folder)).length, 6)
})
