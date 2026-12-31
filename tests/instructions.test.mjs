import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Instructions } from '../src/main/instructions.mjs'
import { kilnTools } from '../src/main/tools.mjs'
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

test('one made with a name and text never takes the place of another', async (t) => {
  const { it, folder } = await setup(t)
  assert.equal((await it.create(' GitLab ', '用 glab')).name, 'GitLab')
  await assert.rejects(it.create('gitlab', '别的'), /同名/)
  await assert.rejects(it.create('../up', '别的'), /指令名称/)
  assert.deepEqual(await readdir(folder), ['GitLab.md'])
  assert.equal(await readFile(path.join(folder, 'GitLab.md'), 'utf8'), '用 glab')
})

test('Claude writes and picks them with its tool, and the user is shown what it wrote', async (t) => {
  const { it, folder } = await setup(t)
  const shown = []
  const { instance } = kilnTools({
    show: async (what) => void shown.push(path.basename(what.path)),
    instructions: Object.assign(Object.create(it), {
      root: '/a',
      remove: (name) => it.remove(name, (file) => rm(file)),
    }),
  })
  const [here, there] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '1' })
  await Promise.all([instance.connect(there), client.connect(here)])
  t.after(() => client.close())
  const use = async (input) => {
    const { content, isError } = await client.callTool({ name: 'instruction', arguments: input })
    return (isError ? 'failed: ' : '') + content[0].text
  }
  assert.equal(await use({ action: 'list' }), 'There are no instructions.')
  assert.match(await use({ action: 'create', name: '测试机' }), /^failed: Give the text/)
  // A new one is for the project at hand, unless something else is asked for.
  assert.match(
    await use({ action: 'create', name: '测试机', text: '用密钥登录' }),
    /^“测试机”, used in \/a\./,
  )
  assert.match(await use({ action: 'create', name: 'GitLab', text: '用 glab', use: 'all' }), /every/)
  assert.deepEqual(shown, ['测试机.md', 'GitLab.md'])
  assert.match(await it.text('/b'), /glab$/)
  // What it wrote itself it may change; what the user changed since, only once it has seen that.
  assert.match(await use({ action: 'update', name: '测试机', text: '用密钥登录。' }), /^“测试机”/)
  await writeFile(path.join(folder, '测试机.md'), '用户改过')
  const refused = await use({ action: 'update', name: '测试机', text: '覆盖' })
  assert.match(refused, /^failed: Not changed[\s\S]*用户改过$/)
  assert.equal(await readFile(path.join(folder, '测试机.md'), 'utf8'), '用户改过')
  await use({
    action: 'update',
    name: '测试机',
    text: '用户改过，又加一句',
    rename: '服务器',
    use: 'none',
  })
  assert.match(await use({ action: 'read', name: '服务器' }), /not used anywhere\n\n用户改过，又加一句$/)
  // Only for this project: no longer for all.
  const opened = shown.length
  assert.match(await use({ action: 'update', name: 'GitLab', use: 'project' }), /used in \/a$/)
  assert.equal(await it.text('/b'), '')
  assert.equal(shown.length, opened, 'nothing written, nothing shown')
  await use({ action: 'delete', name: 'GitLab' })
  assert.deepEqual(await readdir(folder), ['服务器.md'])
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
