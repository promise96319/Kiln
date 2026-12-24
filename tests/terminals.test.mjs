import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Terminals, environment, hyper } from '../src/main/terminals.mjs'
import { filesIn } from '../src/shared/paths.mjs'

test('files are found in output, with the line numbers written after them', () => {
  const files = (text) => filesIn(text).map((f) => [text.slice(f.start, f.end), f.paths[0], f.line])
  assert.deepEqual(files('at load (src/a.ts:12:5)'), [['src/a.ts:12:5', 'src/a.ts', 12]])
  assert.deepEqual(files('src/a.ts(7,3): error TS1'), [['src/a.ts(7,3)', 'src/a.ts', 7]])
  assert.deepEqual(files('  File "lib/b.py", line 9, in f'), [['lib/b.py', 'lib/b.py', 9]])
  assert.deepEqual(files('at file:///x/%E4%B8%AD.mjs:3:1'), [
    ['file:///x/%E4%B8%AD.mjs:3:1', '/x/中.mjs', 3],
  ])
  assert.deepEqual(files('修改了 文档/说明.md。 app/[id]/page.tsx.'), [
    ['文档/说明.md。', '文档/说明.md。', undefined],
    ['app/[id]/page.tsx', 'app/[id]/page.tsx', undefined],
  ])
  assert.deepEqual(files('see https://a.b/c.ts or (http://localhost:80/x.js) done'), [])
  assert.deepEqual(filesIn('+++ b/src/a.ts')[0].paths, ['b/src/a.ts', 'src/a.ts'])
})

test('a shell inherits the environment, without what is about Kiln itself', () => {
  const env = environment({ PATH: '/bin', ELECTRON_RUN_AS_NODE: '1', KILN_TEST_GATEWAY: 'x', TMUX: 'y' })
  assert.equal(env.PATH, '/bin')
  assert.equal(env.TERM, 'xterm-256color')
  for (const key of ['ELECTRON_RUN_AS_NODE', 'KILN_TEST_GATEWAY', 'TMUX']) assert.ok(!(key in env))
  if (process.platform === 'win32') return
  assert.match(env.LANG, /\.UTF-8$/)
  assert.equal(environment({}, 'xx-YY').LANG, 'en_US.UTF-8')
  assert.equal(environment({ LANG: 'fr_FR.UTF-8' }).LANG, 'fr_FR.UTF-8')
})

test("Hyper's look is read from its settings, and settings that fail are left out", async (t) => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'kiln-hyper-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, '.hyper.js')
  assert.equal(hyper([file]), undefined)
  await writeFile(
    file,
    `const red = '#f00'
     module.exports = { config: { fontSize: 13, cursorShape: 'BLOCK', backgroundColor: '#000', colors: { red, blue: 3 } } }`,
  )
  const look = hyper([file])
  assert.equal(look.fontSize, 13)
  assert.equal(look.cursorShape, 'block')
  assert.equal(look.background, '#000')
  assert.deepEqual(look.colors, { red: '#f00' })
  await writeFile(file, 'module.exports = { config: require("fs") }')
  assert.equal(hyper([file]), undefined)
  await writeFile(file, 'for (;;) {}')
  assert.equal(hyper([file]), undefined)
})

test(
  'a shell keeps what it printed and says when it ends',
  { skip: process.platform === 'win32' },
  async (t) => {
    const cwd = await realpath(await mkdtemp(path.join(tmpdir(), 'kiln-shell-')))
    const before = process.env.SHELL
    process.env.SHELL = '/bin/sh'
    let printed = ''
    let ended
    const done = new Promise((resolve) => (ended = resolve))
    const shells = new Terminals((key, e) => {
      assert.equal(key, 'one')
      if ('data' in e) {
        assert.equal(e.at, printed.length)
        printed += e.data
      } else if ('exit' in e) ended(e)
    })
    t.after(async () => {
      shells.stop()
      if (before === undefined) delete process.env.SHELL
      else process.env.SHELL = before
      await rm(cwd, { recursive: true, force: true })
    })
    const size = { root: cwd, cwd, cols: 80, rows: 24 }
    assert.deepEqual(await shells.open('one', size), { kept: '', end: 0 })
    shells.write('one', 'pwd -P; echo sum-$((40+2))\r')
    const until = async (ok) => {
      for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50))
      assert.ok(ok(), printed)
    }
    await until(() => printed.includes('sum-42'))
    assert.ok(printed.includes(cwd))
    const again = await shells.open('one', size)
    assert.equal(again.kept, printed)
    assert.equal(again.end, printed.length)
    shells.clear('one')
    assert.equal((await shells.open('one', size)).kept, '')
    shells.write('one', 'exit 3\r')
    assert.equal((await done).exit, 3)
    assert.equal(shells.shells.size, 0)
  },
)

test(
  'tabs: where each shell is, what runs there, and the files its output names',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'kiln-tabs-')))
    const inner = path.join(root, '中文 夹')
    await mkdir(inner)
    await writeFile(path.join(inner, 'a.ts'), '')
    await writeFile(path.join(root, 'top.ts'), '')
    const before = process.env.SHELL
    process.env.SHELL = '/bin/sh'
    const shells = new Terminals(() => {})
    t.after(async () => {
      shells.stop()
      if (before === undefined) delete process.env.SHELL
      else process.env.SHELL = before
      await rm(root, { recursive: true, force: true })
    })
    const until = async (ok, what) => {
      for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50))
      assert.ok(ok(), what + ' ' + JSON.stringify(shells.list(root)))
    }
    const size = { root, cwd: root, cols: 80, rows: 24 }
    await shells.open('one', size)
    await until(() => shells.list(root)[0].cwd === root, 'starts in the folder')
    shells.write('one', "cd '中文 夹'\r")
    await until(() => shells.list(root)[0].name === '中文 夹', 'follows cd')
    await shells.open('two', { ...size, from: 'one' })
    await until(() => shells.list(root)[1].cwd === inner, 'opens where the other is')
    assert.deepEqual(
      await shells.files('one', [
        ['a.ts'],
        ['top.ts'],
        ['../top.ts'],
        ['none.ts', '../top.ts'],
        ['..'],
        ['/etc/hosts'],
      ]),
      ['中文 夹/a.ts', 'top.ts', 'top.ts', 'top.ts', null, null],
    )
    shells.write('two', 'sleep 20\r')
    await until(() => shells.list(root)[1].command === 'sleep 20', 'names the command')
    assert.equal(shells.busy('one'), false)
    assert.equal(shells.busy('two'), true)
    assert.equal(shells.busy(), true)
    shells.write('two', '\x03')
    await until(() => !shells.list(root)[1].command, 'and its end')
    // The first program of a pipeline ends while the rest go on. On Linux, where only these tests run,
    // node-pty gives the shell's name then, as if nothing ran.
    if (process.platform === 'darwin') {
      shells.write('two', 'true | sleep 20\r')
      await until(() => shells.list(root)[1].command === 'sleep 20', 'names what is left of a pipeline')
      assert.equal(shells.busy('two'), true)
      shells.write('two', '\x03')
      await until(() => !shells.list(root)[1].command, 'and the end of that')
    }
    shells.close('two')
    assert.equal(shells.list(root).length, 1)
    assert.deepEqual(shells.list('elsewhere'), [])
    // With the page gone, a long output runs to its end without anyone drawing it.
    shells.detach()
    shells.write('one', 'seq 1 300000 > /dev/tty; touch ../finished\r')
    const done = async () => (await shells.files('one', [['../finished']]))[0]
    for (let i = 0; i < 200 && !(await done()); i++) await new Promise((r) => setTimeout(r, 50))
    assert.equal(await done(), 'finished')
  },
)
