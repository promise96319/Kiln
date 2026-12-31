import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, readFile, realpath, symlink, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { gateway } from './gateway.mjs'
import { resources, prepareBot, parseServers } from '../src/main/bot-resources.mjs'
import { Store, blank, rebase, truncate } from '../src/main/store.mjs'
import { fileReference, routeBot } from '../src/shared/bots.mjs'
import { withNotes } from '../src/shared/notes.mjs'
import { findCommands, skillsIn, slashAt } from '../src/shared/commands.mjs'
import {
  Runner,
  connection,
  chromeByDefault,
  endpoint,
  cli,
  catalog,
  gatewayModels,
  commandRows,
  rewindFiles,
  forget,
  backfill,
  delta,
  entitle,
  proposal,
  usageWindows,
} from '../src/main/agent.mjs'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { read, changes, tree, keep, versions, scratch, mentions } from '../src/main/files.mjs'
import { Pages } from '../src/main/pages.mjs'
import { setLanguage } from '../src/shared/i18n.mjs'

// The assertions below are written against the Chinese texts; one test checks the English.
setLanguage('zh')

test('errors and notices from the desktop process follow the interface language', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ember-language-'))
  try {
    setLanguage('en')
    const store = new Store(path.join(dir, 'client.db'))
    assert.throws(() => store.find('missing'), { message: 'Couldn’t find this session.' })
    assert.throws(() => store.create(dir), { message: 'Add the project first.' })
    store.project(dir)
    const chat = store.create(dir)
    assert.equal(chat.title, 'New session')
    assert.throws(() => parseServers('{'), { message: 'Check the MCP JSON format.' })
    // The language last chosen is kept, so a store opened before the window says it is used at once.
    store.set('language', 'zh')
    setLanguage('en')
    const again = new Store(path.join(dir, 'client.db'))
    assert.throws(() => again.find('missing'), { message: '找不到对话' })
    again.db.close()
    store.db.close()
  } finally {
    setLanguage('zh')
    await rm(dir, { recursive: true, force: true })
  }
})

test('line counts come from what an edit changes, not from the context it repeats', () => {
  assert.deepEqual(delta('Write', { content: 'a\nb\n' }), { added: 2, removed: 0 })
  assert.deepEqual(delta('Write', { content: '' }), { added: 0, removed: 0 })
  assert.deepEqual(delta('Edit', { old_string: 'a\nb\nc', new_string: 'a\nx\ny\nc' }), {
    added: 2,
    removed: 1,
  })
  assert.deepEqual(delta('Edit', { old_string: 'a\na', new_string: 'a' }), { added: 0, removed: 1 })
  assert.deepEqual(
    delta('MultiEdit', {
      edits: [
        { old_string: 'a', new_string: 'b' },
        { old_string: 'c\nd', new_string: 'c' },
      ],
    }),
    { added: 1, removed: 2 },
  )
  assert.deepEqual(delta('Bash', { command: 'ls' }), {})
})

async function temp(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ember-test-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }))
  return dir
}
const sample = (id = 'abc') => ({
  id,
  provider: 'custom',
  mode: 'default',
  root: process.cwd(),
  events: [],
})
const cfg = { url: 'http://127.0.0.1:5888', key: 'test-secret', model: 'test-model', dir: tmpdir() }
const questions = [
  {
    question: '选哪个？',
    header: '选择',
    multiSelect: false,
    options: [
      { label: '甲', description: '第一项' },
      { label: '乙', description: '第二项' },
    ],
  },
]
test('bot settings persist across restarts', async (t) => {
  const dir = await temp(t)
  const location = path.join(dir, 'bots.db')
  let store = new Store(location)
  try {
    const [bot] = store.saveBot({ name: 'review', prompt: '检查变更' })
    assert.throws(() => store.saveBot({ name: 'REVIEW', prompt: '检查异常' }), /已存在/)
    assert.throws(() => store.saveBot({ name: '@review', prompt: '检查异常' }), /名称/)
    assert.throws(() => store.saveBot({ name: 'test', prompt: ' ' }), /职责/)
    store.saveBot({
      ...bot,
      name: '审查员',
      tools: ['Read'],
      skills: ['project'],
      ownSkills: [{ name: 'test', content: 'abc' }],
    })
    store.db.close()
    store = new Store(location)
    assert.equal(store.bot(bot.id).name, '审查员')
    assert.deepEqual(store.bot(bot.id).tools, ['Read'])
    assert.deepEqual(store.bot(bot.id).skills, ['project'])
    assert.deepEqual(store.deleteBot(bot.id), [])
    assert.throws(() => store.bot(bot.id))
  } finally {
    store.db.close()
  }
})
test('新建 goes back to the blank conversation of the project, with the defaults', async (t) => {
  const dir = await temp(t)
  const store = new Store(path.join(dir, 'chats.db'))
  try {
    const other = path.join(dir, 'other')
    store.project(dir)
    store.project(other)
    const first = store.open(dir)
    const set = (c) => [c.provider, c.model, c.effort, c.mode]
    const fresh = ['local', 'claude-opus-5-6', 'high', 'auto']
    assert.deepEqual(set(first), fresh)
    // One left over from before, by hand and in the other language, counts as blank and is reset.
    Object.assign(first, { mode: 'default', model: '', effort: '', title: 'New session' })
    assert.equal(store.open(dir), first)
    assert.deepEqual(set(first), fresh)
    assert.equal(store.chats.length, 1)
    // Each project has its own.
    assert.notEqual(store.open(other), first)
    // The access method follows the setting; a custom API keeps its own model.
    assert.equal(store.open(dir, 'custom'), first)
    assert.deepEqual(set(first), ['custom', '', '', 'auto'])
    // Anything sent or set up is left alone.
    for (const used of [
      { events: [{ kind: 'user', text: '问' }] },
      { title: '改过名' },
      { pinned: true },
    ]) {
      const chat = store.open(dir)
      Object.assign(chat, used)
      const next = store.open(dir)
      assert.notEqual(next, chat, JSON.stringify(used))
      assert.deepEqual(next.events, [])
    }
  } finally {
    store.db.close()
  }
})
test('a conversation can belong to no project, and its folder is named after its first message', async (t) => {
  const dir = await realpath(await temp(t))
  const store = new Store(path.join(dir, 'chats.db'))
  try {
    store.lobby = path.join(dir, 'lobby')
    store.project(dir)
    const loose = store.open('')
    assert.equal(loose.loose, true)
    assert.equal(loose.root, store.lobby)
    assert.ok(blank(loose))
    // It is reused like a project's blank conversation, and never mixed up with one.
    assert.equal(store.open(''), loose)
    assert.notEqual(store.open(dir), loose)
    assert.equal(store.open(dir).loose, undefined)
    // A fork stays outside any project, in the same folder.
    loose.root = path.join(dir, 'used')
    loose.events = [{ kind: 'user', text: '问', tail: 't' }]
    const fork = store.branch(loose, 1)
    assert.deepEqual([fork.loose, fork.root], [true, loose.root])
  } finally {
    store.db.close()
  }
  const day = path.join(dir, 'Kiln', '2026-12-22')
  const made = (text) => path.relative(day, scratch(day, text))
  assert.equal(made('整理发票，按月份'), '整理发票-按月份')
  // Same length, so Claude Code would file both under one name.
  assert.equal(made('分析数据，出个图'), '分析数据-出个图-2')
  assert.equal(made('Fix the build!'), 'Fix-the-build')
  assert.equal(made('fix the build'), 'fix-the-build-2')
  assert.equal(made('../../etc'), 'etc')
  assert.equal(made('？！'), 'chat')
  assert.equal(made('con'), 'chat-2')
})
test(
  'a moved conversation keeps its context, and restoring files leaves the new folder’s own files alone',
  { timeout: 90000 },
  async (t) => {
    const dir = await realpath(await temp(t))
    const [a, b] = ['a', 'b'].map((n) => path.join(dir, n))
    await mkdir(a)
    await mkdir(b)
    const { server, url, requests } = await gateway(undefined, [])
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(dir, 'settings') }
    const chat = { ...sample(), root: a }
    const runner = new Runner((c) => {
      const req = c.events.findLast((e) => e.kind === 'request' && !e.reply)
      if (c.status === 'waiting' && req) runner.answer(c, req.id, { action: 'allow' })
    })
    await runner.run(chat, '写入测试文件 ' + path.join(a, 'same.txt'), config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    const session = chat.session
    const old = chat.events.find((e) => e.kind === 'user')
    await writeFile(path.join(b, 'same.txt'), 'mine\n')
    rebase(chat, b)
    assert.equal(chat.events.find((e) => e.kind === 'tool').file, '../a/same.txt')

    await runner.run(chat, '写入测试文件 ' + path.join(b, 'new.txt'), config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.equal(chat.session, session)
    const sent = requests.findLast((r) => JSON.stringify(r.messages).includes('new.txt'))
    assert.match(JSON.stringify(sent.messages), /same\.txt/)
    assert.equal(await readFile(path.join(b, 'new.txt'), 'utf8'), 'one\ntwo\n')

    // The user edits the file that shares a name with one Claude wrote in the old folder.
    await writeFile(path.join(b, 'same.txt'), 'mine, edited\n')
    assert.deepEqual((await rewindFiles(chat, config, old.checkpoint)).filesChanged, [])
    const latest = chat.events.findLast((e) => e.kind === 'user')
    const preview = await rewindFiles(chat, config, latest.checkpoint)
    assert.deepEqual(
      preview.filesChanged.map((f) => path.basename(f)),
      ['new.txt'],
    )
    await rewindFiles(chat, config, latest.checkpoint, preview)
    await assert.rejects(readFile(path.join(b, 'new.txt')), { code: 'ENOENT' })
    assert.equal(await readFile(path.join(b, 'same.txt'), 'utf8'), 'mine, edited\n')
    assert.equal(await readFile(path.join(a, 'same.txt'), 'utf8'), 'one\ntwo\n')
  },
)
test('deleting a chat drops its record and only its own SDK history', async (t) => {
  const dir = await temp(t)
  const location = path.join(dir, 'chats.db')
  let store = new Store(location)
  try {
    store.project(dir)
    const kept = store.create(dir)
    const gone = store.create(dir)
    assert.equal(store.remove(gone.id), gone)
    assert.throws(() => store.find(gone.id), /找不到对话/)
    store.db.close()
    store = new Store(location)
    assert.deepEqual(
      store.chats.map((c) => c.id),
      [kept.id],
    )
  } finally {
    store.db.close()
  }
  const [mine, other] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  const project = path.join(dir, 'projects', 'D--work-demo')
  const files = (id) => [
    path.join(project, id + '.jsonl'),
    path.join(project, id, 'subagents', 'a.jsonl'),
    path.join(dir, 'file-history', id, 'backup'),
  ]
  for (const file of [...files(mine), ...files(other)]) {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, '{}')
  }
  await forget(dir, mine)
  await forget(dir, mine)
  await forget(dir, '../' + other)
  await forget(path.join(dir, 'missing'), other)
  for (const file of files(mine)) await assert.rejects(readFile(file))
  for (const file of files(other)) await readFile(file)
})
test('legacy chats recover prompt and turn-end ids from the SDK transcript', () => {
  const m = (type, uuid, content, extra = {}) => ({
    type,
    uuid,
    message: { content },
    parent_tool_use_id: null,
    ...extra,
  })
  const transcript = [
    m('user', 'u1', '第一问'),
    m('assistant', 'a1', [{ type: 'tool_use', id: 't', name: 'Read', input: {} }]),
    m('user', 'r1', [{ type: 'tool_result', tool_use_id: 't', content: '第二问' }]),
    m('assistant', 'sub', [{ type: 'text', text: '子任务' }], { parent_tool_use_id: 't' }),
    m('user', 'meta', [{ type: 'text', text: '<system-reminder>提示</system-reminder>' }]),
    m('assistant', 'a2', [{ type: 'text', text: '回答一' }]),
    m('user', 'u2', [{ type: 'text', text: '背景\n当前任务\n第二问' }]),
    m('assistant', 'a3', [{ type: 'text', text: '回答二' }]),
    m('user', 'u3', '第三问'),
  ]
  const chat = {
    events: [
      { kind: 'user', text: '第一问' },
      { kind: 'assistant', text: '回答一' },
      { kind: 'user', text: '第二问' },
      { kind: 'user', text: '第三问' },
      { kind: 'user', text: '不在记录里' },
    ],
  }
  assert.equal(backfill(chat, transcript), true)
  const ids = chat.events.filter((e) => e.kind === 'user').map((e) => [e.checkpoint, e.tail])
  assert.deepEqual(ids, [
    ['u1', 'a2'],
    ['u2', 'a3'],
    ['u3', undefined],
    [undefined, undefined],
  ])
  assert.equal(backfill(chat, transcript), false)
  const kept = { events: [{ kind: 'user', text: '第一问', checkpoint: 'u1', tail: 'x' }] }
  assert.equal(backfill(kept, transcript), false)
  assert.equal(kept.events[0].tail, 'x')
})
test('only explicit mentions select bots and keep file references intact', () => {
  const bots = [
    { name: 'review', id: 'r' },
    { name: '测试', id: 't' },
  ]
  const parse = (text) => routeBot(text, bots)
  const job = parse('@REVIEW 检查 @src/main.tsx')
  assert.equal(job.bot.id, 'r')
  assert.equal(job.task, '检查 @src/main.tsx')
  assert.equal(parse('麻烦，@review 检查').bot.id, 'r')
  assert.equal(parse('@测试 @review 检查').multiple, true)
  assert.equal(parse('@review @review 检查').multiple, false)
  assert.equal(parse('@review').task, '')
  assert.equal(parse('继续').bot, undefined)
  assert.equal(parse('评论 1：\n> 交给 @review 检查\n\n为什么？').bot, undefined)
  assert.deepEqual(
    parse('@测试 @review @测试 检查').selected.map((b) => b.id),
    ['t', 'r'],
  )
  assert.equal(fileReference('review', bots), '@./review')
  for (const text of [
    '@review/main.ts',
    '@review.ts',
    '@./review',
    'x@review',
    '`@review`',
    '```\n@review\n```',
  ]) {
    assert.equal(parse(text).explicit, false)
    assert.equal(parse(text).task, text)
  }
})
const team = [
  { id: 'a', name: 'alpha', prompt: 'alpha role', tools: ['Read'], effort: 'high' },
  { id: 'b', name: 'beta', prompt: 'beta role' },
]
test('serial bot runs resume the primary session and stop at the first failure', async () => {
  const chat = sample()
  const seen = []
  const runner = new Runner(
    () => {},
    async function* ({ options }) {
      seen.push(options)
      yield { type: 'system', subtype: 'init', session_id: 'chain' }
      yield {
        type: 'assistant',
        uuid: 'answer-' + seen.length,
        message: { content: [{ type: 'text', text: 'reply' }] },
      }
      yield { type: 'result', subtype: 'success' }
    },
  )
  await runner.run(chat, '@alpha @beta 串行', cfg, routeBot('@alpha @beta 串行', team))
  assert.equal(seen.length, 2)
  assert.equal(seen[1].resume, 'chain')
  assert.deepEqual(seen[0].tools, ['Read'])
  assert.equal(seen[0].effort, 'high')
  assert.equal(chat.events[0].tail, 'answer-2')
  assert.deepEqual(
    chat.events.slice(1).map((e) => e.author.name),
    ['alpha', 'beta'],
  )
  runner.invoke = async function* () {
    yield { type: 'result', subtype: 'error', result: 'test failed' }
  }
  await runner.run(chat, '@alpha @beta 重试', cfg, routeBot('@alpha @beta 重试', team))
  assert.deepEqual(
    chat.events.findLast((e) => e.runs).runs.map((r) => r.state),
    ['error', 'skipped'],
  )
})
test('two concurrent approvals route independently and detached answers reach the main agent once', async () => {
  const chat = sample()
  const prompts = []
  const runner = new Runner(
    () => {},
    async function* ({ options, prompt }) {
      // The prompt is a stream of messages; its first is what was sent.
      prompts.push((await prompt.next()).value.message.content.at(-1).text)
      if (options.agent) {
        const answer = await options.canUseTool(
          'Read',
          { file_path: options.agent },
          { signal: options.abortController.signal },
        )
        yield {
          type: 'assistant',
          uuid: options.agent,
          message: { content: [{ type: 'text', text: options.agent + ' ' + answer.behavior }] },
        }
      } else
        yield {
          type: 'assistant',
          uuid: 'primary',
          message: { content: [{ type: 'text', text: 'ok' }] },
        }
      yield { type: 'result', subtype: 'success' }
    },
  )
  const job = { ...routeBot('@alpha @beta 检查', team), parallel: true }
  const pending = runner.run(chat, '@alpha @beta 检查', cfg, job)
  await new Promise((resolve) => setImmediate(resolve))
  const approvals = chat.events.filter((e) => e.kind === 'request')
  assert.equal(approvals.length, 2)
  runner.answer(chat, approvals[1].id, { action: 'deny', message: 'deny' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(chat.status, 'waiting')
  runner.answer(chat, approvals[0].id, { action: 'allow' })
  await pending
  assert.deepEqual(
    chat.events.filter((e) => e.kind === 'assistant').map((e) => e.text),
    ['ember-a allow', 'ember-b deny'],
  )
  await runner.run(chat, '再检查', cfg)
  assert.match(prompts[2], /ember-b deny/)
  await runner.run(chat, '完成', cfg)
  assert.equal(prompts[3], '完成')
  const stopped = runner.run(chat, '@alpha @beta 再来', cfg, job)
  runner.stop(chat.id)
  await stopped
  assert.equal(chat.status, 'idle')
  assert.equal(
    chat.events.some((e) => e.kind === 'request' && !e.reply),
    false,
  )
  assert.equal(runner.active.size, 0)
})
test('Bot resource selection loads only linked skills and MCP servers and detects changed commands', async (t) => {
  const root = await temp(t),
    home = path.join(root, 'home')
  const folder = path.join(root, '.claude', 'skills', 'editor')
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'SKILL.md'), 'Project skill definition')
  const config = path.join(root, '.mcp.json')
  await writeFile(config, JSON.stringify({ mcpServers: { local: { command: 'fixture' } } }))
  const list = await resources(root, home)
  const profile = { prompt: 'Main role', skills: [list.skills[0].id], servers: [list.servers[0].id] }
  const bot = prepareBot(profile, '{"other":{"type":"http","url":"http://localhost:3000"}}', list)
  assert.match(bot.prompt, /Project skill definition/)
  assert.equal(bot.mcpServers.local.command, 'fixture')
  assert.equal(bot.mcpServers.other.type, 'http')
  assert.deepEqual(prepareBot({ prompt: 'Other role' }, '', list).mcpServers, {})
  assert.throws(() => parseServers('{"demo":{}}'))
  await writeFile(config, JSON.stringify({ mcpServers: { local: { command: 'changed' } } }))
  const changed = await resources(root, home)
  assert.throws(() => prepareBot(profile, '', changed), /重新选择/)
})
test('custom endpoint and isolation', () => {
  assert.throws(() => endpoint('http://example.com'))
  const { env, settingSources } = connection(sample(), cfg)
  assert.deepEqual(settingSources, [])
  assert.equal(env.ANTHROPIC_BASE_URL, cfg.url)
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined)
})
test('catalog preserves dynamic commands, aliases, init-only and terminal entries', () => {
  const rows = commandRows(
    { rewindFiles() {} },
    [{ name: 'from-plugin', aliases: ['fp'] }, { name: 'terminal' }],
    ['extra'],
    ['terminal'],
  )
  assert.equal(rows.find((r) => r.name === 'fp').aliasOf, 'from-plugin')
  assert.ok(rows.find((r) => r.name === 'terminal').terminal)
  assert.ok(rows.some((r) => r.name === 'extra'))
  assert.ok(rows.some((r) => r.name === 'rewind'))
  assert.deepEqual(commandRows({}, []), [])
})
test('commands and skills are told apart', () => {
  const rows = commandRows(
    {},
    [
      { name: 'clear', builtin: true },
      { name: 'code-review', builtin: true },
      { name: 'planning' },
      { name: 'codex:status' },
      { name: 'server:prompt (MCP)' },
    ],
    ['init-only'],
    [],
    ['code-review'],
  )
  assert.deepEqual(
    rows.filter((r) => r.skill).map((r) => r.name),
    ['code-review', 'planning', 'codex:status'],
  )
})
test('a / opens the menu at the start of a word, and knows whether text comes before it', () => {
  const at = (text) => slashAt(text, text.length)
  assert.deepEqual(at('/Co'), { from: 0, term: 'co', inline: false })
  assert.deepEqual(at('  /co'), { from: 2, term: 'co', inline: false })
  assert.deepEqual(at('先看 /co'), { from: 3, term: 'co', inline: true })
  assert.deepEqual(at('先看，/'), { from: 3, term: '', inline: true })
  assert.deepEqual(slashAt('/co 之后的话', 3), { from: 0, term: 'co', inline: false })
  for (const text of ['src/co', 'and/or', '/Users/me', '/co ', 'https://a'])
    assert.equal(at(text), undefined)
})
test('an @ finds files by name or path, and those Git ignores only when nothing else fits', async (t) => {
  const root = await temp(t)
  execFileSync('git', ['init', '-q'], { cwd: root })
  for (const dir of ['src/parts', 'out']) await mkdir(path.join(root, dir), { recursive: true })
  await writeFile(path.join(root, '.gitignore'), 'out\n')
  for (const file of [
    'src/parts/Composer.tsx',
    'src/图 表.md',
    'src/gone.ts',
    'out/composer.js',
    'out/only.js',
  ])
    await writeFile(path.join(root, file), '')
  execFileSync('git', ['add', '.'], { cwd: root })
  await rm(path.join(root, 'src/gone.ts'))
  const paths = async (term) => (await mentions(root, term)).map((f) => f.path + (f.dir ? '/' : ''))
  assert.deepEqual(await paths('comp'), ['src/parts/Composer.tsx'])
  assert.deepEqual(await paths('src/pa'), ['src/parts/', 'src/parts/Composer.tsx'])
  assert.deepEqual(await paths('图'), ['src/图 表.md'])
  assert.deepEqual(await paths('gone'), [])
  assert.deepEqual(await paths('only'), ['out/only.js'])
  assert.ok((await paths('')).includes('src/'))
})
test('the / menu ranks names before descriptions and other names, and counts use', () => {
  const list = [
    { name: 'security-review', description: '', skill: true },
    { name: 'claude-api', description: 'rewrite prompts' },
    { name: 'rewind', description: '' },
    { name: 'review', description: '', skill: true },
    { name: 'clear', description: '' },
    { name: 'new', description: '', aliasOf: 'clear' },
    { name: '__internal', description: '' },
  ]
  const names = (term, uses) => findCommands(list, term, uses).map((m) => m.command.name)
  assert.deepEqual(names('rew'), ['rewind'])
  assert.deepEqual(names('review'), ['review', 'security-review'])
  assert.deepEqual(names('rewrite'), ['claude-api'])
  assert.deepEqual(names('re', { review: 2 }), ['review', 'rewind', 'security-review'])
  assert.deepEqual(names('nothing'), [])
  // With nothing typed: what was used most, then the rest by name.
  assert.deepEqual(names('', { review: 2, rewind: 1 }), [
    'review',
    'rewind',
    'claude-api',
    'clear',
    'security-review',
  ])
  const [match] = findCommands(list, 'ne')
  assert.deepEqual([match.command.name, match.alias], ['clear', 'new'])
  assert.deepEqual(skillsIn('先 /review，再 /clear 和 src/review', list), ['review'])
})
test(
  'bot file writes request permission and SDK checkpoint restores need no extra model prompts',
  { timeout: 45000 },
  async (t) => {
    const root = await temp(t)
    const target = path.join(root, 'new-file.txt')
    const { server, url, requests } = await gateway([], [], target)
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
    const chat = { ...sample(), root }
    const runner = new Runner((c) => {
      if (c.status === 'waiting') {
        const req = c.events.at(-1)
        runner.answer(c, req.id, {
          action: req.name === 'Write' && req.input.file_path === target ? 'allow' : 'deny',
        })
      }
    })
    const bot = { id: 'writer', name: 'writer', prompt: 'Write a fixture for the test.' }
    const prompt = '@writer create the test file'
    await runner.run(chat, prompt, config, routeBot(prompt, [bot]))
    assert.ok(chat.events.some((e) => e.kind === 'request' && e.name === 'Write' && e.reply))
    assert.ok(requests.some((r) => JSON.stringify(r.system).includes(bot.prompt)))
    const uuid = chat.events[0].checkpoint
    assert.ok(uuid, JSON.stringify(chat.events).slice(0, 500))
    const count = requests.length
    const preview = await rewindFiles(chat, config, uuid)
    assert.ok(preview.filesChanged?.length, JSON.stringify(preview))
    assert.match(await readFile(target, 'utf8'), /checkpoint test/)
    await assert.rejects(rewindFiles(chat, config, uuid, { ...preview, filesChanged: [] }), /重新预览/)
    await rewindFiles(chat, config, uuid, preview)
    await assert.rejects(readFile(target), { code: 'ENOENT' })
    assert.equal(requests.length, count)
  },
)
test(
  'editing a prompt truncates the same SDK session and keeps earlier checkpoints',
  { timeout: 120000 },
  async (t) => {
    const root = await temp(t)
    const target = path.join(root, 'new-file.txt')
    const { server, url, requests } = await gateway([], [], target)
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
    const chat = { ...sample(), root }
    const runner = new Runner((c) => {
      const req = c.events.findLast((e) => e.kind === 'request' && !e.reply)
      if (c.status === 'waiting' && req) runner.answer(c, req.id, { action: 'allow' })
    })
    const turn = (text) => chat.events.find((e) => e.kind === 'user' && e.text === text)
    const sent = (text) =>
      JSON.stringify(requests.findLast((r) => JSON.stringify(r.messages).includes(text))?.messages)
    await runner.run(chat, 'first prompt', config)
    await runner.run(chat, 'second prompt', config)
    assert.match(await readFile(target, 'utf8'), /checkpoint test/)
    const session = chat.session
    const second = turn('second prompt')
    assert.ok(second.checkpoint && turn('first prompt').tail, JSON.stringify(chat.events).slice(0, 600))
    assert.ok(!(await rewindFiles(chat, config, second.checkpoint)).filesChanged?.length)
    truncate(chat, chat.events.indexOf(second))
    assert.equal(chat.at, turn('first prompt').tail)
    await runner.run(chat, 'second edited', config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.equal(chat.session, session)
    assert.equal(chat.at, undefined)
    assert.match(sent('second edited'), /first prompt/)
    assert.doesNotMatch(sent('second edited'), /second prompt/)
    await runner.run(chat, 'third prompt', config)
    assert.match(sent('third prompt'), /second edited/)
    assert.doesNotMatch(sent('third prompt'), /second prompt/)
    const first = turn('first prompt')
    const preview = await rewindFiles(chat, config, first.checkpoint)
    assert.ok(preview.filesChanged?.length, JSON.stringify(preview))
    await rewindFiles(chat, config, first.checkpoint, preview)
    await assert.rejects(readFile(target), { code: 'ENOENT' })
    truncate(chat, 0)
    assert.equal(chat.session, undefined)
    await runner.run(chat, 'first edited', config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.notEqual(chat.session, session)
    assert.doesNotMatch(sent('first edited'), /first prompt|third prompt/)
  },
)
test(
  'pictures reach the model, keep approvals working and leave only metadata on the turn',
  { timeout: 90000 },
  async (t) => {
    const root = await temp(t)
    const target = path.join(root, 'new-file.txt')
    const { server, url, requests } = await gateway([], [], target)
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
    const chat = { ...sample(), root }
    const runner = new Runner((c) => {
      const req = c.events.findLast((e) => e.kind === 'request' && !e.reply)
      if (c.status === 'waiting' && req) runner.answer(c, req.id, { action: 'always' })
    })
    const data =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const images = [{ id: 'pic-1', name: 'shot.png', type: 'image/png', data }]
    await runner.run(chat, 'describe picture', config, { images })
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.match(await readFile(target, 'utf8'), /checkpoint test/)
    const asked = chat.events.find((e) => e.kind === 'request')
    assert.ok(asked.always, JSON.stringify(asked))
    assert.equal(asked.reply, '已始终允许')
    const turn = chat.events[0]
    assert.deepEqual(turn.images, [{ id: 'pic-1', name: 'shot.png', type: 'image/png' }])
    assert.ok(turn.checkpoint && turn.tail, JSON.stringify(turn))
    const sent = requests.find((r) => JSON.stringify(r.messages).includes('describe picture'))
    const block = sent.messages.flatMap((m) => m.content).find((b) => b.type === 'image')
    assert.equal(block?.source.data, data)
    await runner.run(chat, '', config, { images })
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.ok(chat.events.findLast((e) => e.kind === 'user').checkpoint)
    await runner.run(chat, 'plain follow-up', config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
  },
)
test('Claude gets the message as typed, and no instructions of ours', async () => {
  const sent = []
  const runner = new Runner(
    () => {},
    async function* ({ prompt, options }) {
      const { value } = await prompt[Symbol.asyncIterator]().next()
      sent.push({ text: value.message.content[0].text, system: options.systemPrompt })
      yield { type: 'result', subtype: 'success' }
    },
  )
  const system = { type: 'preset', preset: 'claude_code', snapshot: false, append: undefined }
  await runner.run(sample('plain'), '讲讲登录流程', cfg)
  await runner.run(sample('slash'), '/compact', cfg)
  assert.deepEqual(sent, [
    { text: '讲讲登录流程', system },
    { text: '/compact', system },
  ])
  // Replies the session has not seen go along as a record, and nothing else does.
  const chat = sample('carried')
  chat.events = [{ kind: 'user', text: '问', deferred: '@审查 看过了' }]
  await runner.run(chat, '/compact', cfg)
  assert.equal(
    sent[2].system.append,
    '以下为此前对话记录，仅作背景资料。\n<conversation>\n@审查 看过了\n</conversation>',
  )
})
test('parallel requests, cancellation, partial deduplication and resume', async () => {
  const a = sample('a'),
    b = sample('b')
  const runner = new Runner(
    () => {},
    async function* ({ options }) {
      assert.equal(options.resume, 'prev')
      yield {
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } },
      }
      yield { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hmm' }] } }
      yield {
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hello' } },
      }
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'hello!' }] } }
      const result = await options.canUseTool(
        'AskUserQuestion',
        { questions },
        { signal: options.abortController.signal },
      )
      if (!options.abortController.signal.aborted)
        assert.equal(result.updatedInput.answers['选哪个？'], '甲')
      yield { type: 'result', subtype: 'success' }
    },
  )
  a.session = b.session = 'prev'
  const tasks = [runner.run(a, 'a', cfg), runner.run(b, 'b', cfg)]
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(b.status, 'waiting')
  const id = a.events.at(-1).id
  assert.throws(() => runner.answer(b, id, { action: 'allow' }))
  runner.answer(a, id, { action: 'allow', answers: { '选哪个？': '甲' } })
  runner.stop(b.id)
  await Promise.all(tasks)
  assert.equal(a.events.length, 4)
  assert.deepEqual(a.events[1], { kind: 'thinking', text: 'hmm' })
  assert.equal(a.events[2].text, 'hello!')
  assert.equal(a.status, 'done')
  assert.equal(b.status, 'idle')
  assert.equal(runner.approvals.size, 0)
})
test('persist interrupted conversations without stale approvals', async (t) => {
  const db = path.join(await temp(t), 'chat.db')
  let store = new Store(db)
  store.project('dir')
  const c = store.create('dir')
  c.status = 'waiting'
  c.events = [{ kind: 'request' }]
  store.save(c)
  store.db.close()
  store = new Store(db)
  assert.equal(store.find(c.id).events[0].reply, '已取消')
  store.db.close()
})
test('project boundary, nested Git paths, changed, deleted and untracked files', async (t) => {
  const dir = await temp(t)
  const git = (...args) => execFileSync('git', args, { cwd: dir })
  git('init', '-q')
  await writeFile(path.join(dir, 'outside.txt'), 'secret')
  const root = path.join(dir, 'sub')
  await mkdir(root)
  await writeFile(path.join(root, '中文.md'), 'original')
  await writeFile(path.join(root, 'removed'), 'old')
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'initial')
  await rm(path.join(root, 'removed'))
  await writeFile(path.join(root, '中文.md'), 'edited')
  await writeFile(path.join(root, 'new.txt'), 'new')
  assert.deepEqual(await changes(root), [
    { path: 'new.txt', kind: 'added', added: 1, removed: 0 },
    { path: 'removed', kind: 'deleted', added: 0, removed: 1 },
    { path: '中文.md', kind: 'modified', added: 1, removed: 1 },
  ])
  assert.equal((await read(root, '中文.md', true)).previous.text, 'original')
  assert.equal((await read(root, 'removed', true)).current, undefined)
  assert.equal((await read(root, 'new.txt', true)).current.text, 'new')
  await assert.rejects(read(root, '../outside.txt'))
  // A missing file is named as such, inside the project or out, not by the system's own message.
  for (const gone of ['removed', '../../gone/ok.png'])
    await assert.rejects(read(root, gone), { message: '找不到文件', code: 'ENOENT' })
  await assert.rejects(tree(dir, '.git'))
})
test('changes name renames and conflicts, and work before the first commit', async (t) => {
  const root = await temp(t)
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
      stdio: 'pipe',
    })
  const write = (name, text) => writeFile(path.join(root, name), text)
  git('init', '-q', '-b', 'main')
  await write('old.txt', 'one\ntwo\nthree\n')
  await write('both.txt', 'base\n')
  await write('plain.txt', 'a\nb\nc\nd\n')
  git('add', 'old.txt')
  // Staged and untracked files are both simply new, and one deleted again is no change at all.
  await write('gone.txt', 'x')
  git('add', 'gone.txt')
  await rm(path.join(root, 'gone.txt'))
  assert.deepEqual(await changes(root), [
    { path: 'both.txt', kind: 'added', added: 1, removed: 0 },
    { path: 'old.txt', kind: 'added', added: 3, removed: 0 },
    { path: 'plain.txt', kind: 'added', added: 4, removed: 0 },
  ])
  git('add', '-A')
  git('commit', '-qm', 'a')
  git('checkout', '-qb', 'other')
  await write('both.txt', 'theirs\n')
  git('commit', '-qam', 'b')
  git('checkout', '-q', 'main')
  await write('both.txt', 'ours\n')
  git('commit', '-qam', 'c')
  assert.throws(() => git('merge', 'other'))
  git('mv', 'old.txt', 'renamed.txt')
  await write('image.bin', Buffer.from([1, 0, 2]))
  // A new file like one that was deleted is not taken for its new name while Git lists them apart.
  await rm(path.join(root, 'plain.txt'))
  await write('plainer.txt', 'a\nb\nc\nd\n')
  git('add', 'plainer.txt')
  const list = await changes(root)
  assert.deepEqual(
    list.map((f) => [f.path, f.kind, f.from, f.added, f.removed]),
    [
      ['both.txt', 'conflict', undefined, 4, 0],
      ['image.bin', 'added', undefined, undefined, undefined],
      ['plain.txt', 'deleted', undefined, 0, 4],
      ['plainer.txt', 'added', undefined, 4, 0],
      ['renamed.txt', 'renamed', 'old.txt', 0, 0],
    ],
  )
  assert.equal((await read(root, 'renamed.txt', true)).previous.text, 'one\ntwo\nthree\n')
  assert.equal((await read(root, 'both.txt', true)).previous.text, 'ours\n')
})
test('pictures open up to 20 MB and text up to 2 MB, also from the last commit', async (t) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'ember-large-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root })
  const bytes = (n, fill) => Buffer.alloc(n * 1024 * 1024, fill)
  const sized = (v) => Buffer.from(v.image.split(',')[1], 'base64').length
  git('init', '-q')
  await writeFile(path.join(root, 'shot.png'), bytes(6, 1))
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  await writeFile(path.join(root, 'shot.png'), bytes(7, 2))
  await writeFile(path.join(root, 'new.png'), bytes(5, 3))
  await writeFile(path.join(root, 'huge.png'), bytes(21, 4))
  await writeFile(path.join(root, 'long.txt'), bytes(3, 'a'))
  const { current, previous } = await read(root, 'shot.png', true)
  assert.deepEqual([sized(previous), sized(current)], [6 * 1024 * 1024, 7 * 1024 * 1024])
  await assert.rejects(read(root, 'huge.png'), /20 MB/)
  await assert.rejects(read(root, 'long.txt'), /2 MB/)
  // A new picture is listed without line counts.
  const added = (await changes(root)).find((f) => f.path === 'new.png')
  assert.deepEqual([added.kind, added.added], ['added', undefined])
})

test('catalog lists SDK commands without sending a message and separates gateway models', async (t) => {
  const root = await temp(t)
  const { server, url, requests } = await gateway()
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const config = { ...cfg, url, dir: path.join(root, 'settings') }
  const { models, commands } = await catalog({ ...sample(), root }, config)
  assert.deepEqual(models, [])
  assert.ok(commands.some((c) => c.name === 'context'))
  assert.ok((await gatewayModels(config)).some((m) => m.value === 'claude-opus-4-6'))
  assert.equal(requests.length, 0)
})
test('denial, plan approval and stale responses', async () => {
  const runner = new Runner(() => {})
  const c = { ...sample(), mode: 'plan' }
  const { signal } = new AbortController()
  const tool = runner.ask(c, 'Write', { file_path: 'a.txt' }, signal)
  const id = c.events.at(-1).id
  runner.answer(c, id, { action: 'deny', message: '不要写入' })
  assert.deepEqual(await tool, { behavior: 'deny', message: '不要写入' })
  assert.throws(() => runner.answer(c, id, { action: 'allow' }))
  const plan = runner.ask(c, 'ExitPlanMode', { plan: '检查代码' }, signal)
  runner.answer(c, c.events.at(-1).id, { action: 'allow' })
  assert.equal((await plan).behavior, 'allow')
  assert.equal(c.mode, 'default')
  // Accepting a plan can name the mode to continue in; refusing with nothing to say stops the turn.
  c.mode = 'plan'
  const again = runner.ask(c, 'ExitPlanMode', { plan: '检查代码' }, signal)
  runner.answer(c, c.events.at(-1).id, { action: 'allow', mode: 'acceptEdits' })
  assert.deepEqual((await again).updatedPermissions, [
    { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
  ])
  assert.equal(c.mode, 'acceptEdits')
  const refused = runner.ask(c, 'Write', { file_path: 'a.txt' }, signal)
  runner.answer(c, c.events.at(-1).id, { action: 'deny' })
  assert.equal((await refused).stop, true)
})
test('a proposed edit is shown in place with the lines around it', async (t) => {
  const root = await temp(t)
  await writeFile(path.join(root, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\n')
  const { diff, exists } = proposal(root, 'Edit', {
    file_path: path.join(root, 'a.txt'),
    old_string: 'four',
    new_string: 'FOUR\nmore',
  })
  assert.equal(exists, true)
  assert.deepEqual(
    diff.map((r) => [r.sign, r.a, r.b, r.text]),
    [
      [' ', 1, 1, 'one'],
      [' ', 2, 2, 'two'],
      [' ', 3, 3, 'three'],
      ['-', 4, undefined, 'four'],
      ['+', undefined, 4, 'FOUR'],
      ['+', undefined, 5, 'more'],
      [' ', 5, 6, 'five'],
      [' ', 6, 7, 'six'],
    ],
  )
  const fresh = proposal(root, 'Write', { file_path: path.join(root, 'b.txt'), content: 'x\ny\n' })
  assert.equal(fresh.exists, false)
  assert.deepEqual(fresh.diff, [
    { sign: '+', b: 1, text: 'x' },
    { sign: '+', b: 2, text: 'y' },
  ])
})
test('a message sent while a turn runs joins that turn', { timeout: 45000 }, async (t) => {
  const root = await temp(t)
  const { server, url, requests } = await gateway()
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const chat = { ...sample(), root, provider: 'custom' }
  const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
  let steered = false
  const runner = new Runner((c) => {
    const req = c.events.find((e) => e.kind === 'request' && !e.reply)
    if (c.status !== 'waiting' || !req || steered) return
    steered = true
    assert.equal(runner.steer(c, '顺便一提'), true)
    setTimeout(() => runner.answer(c, req.id, { action: 'allow', answers: { '选哪个？': '甲' } }), 300)
  })
  t.signal.addEventListener('abort', () => runner.stop(chat.id))
  await runner.run(chat, '请让我选择', config)
  assert.equal(chat.status, 'done', JSON.stringify(chat.events).slice(-1000))
  const sent = chat.events.find((e) => e.text === '顺便一提')
  assert.equal(sent.steer, 'seen')
  assert.equal(chat.events.at(-1).text, '选择已收到')
  assert.ok(chat.events.indexOf(sent) > chat.events.findIndex((e) => e.kind === 'request'))
  assert.ok(
    requests.some(
      (r) =>
        /tool_result/.test(JSON.stringify(r.messages.at(-1))) &&
        /顺便一提/.test(JSON.stringify(r.messages.at(-1))),
    ),
  )
  assert.equal(runner.steer(chat, '太晚了'), false)
})
test('a running conversation forks at its last finished step, or before its turn', async (t) => {
  const dir = await temp(t)
  const store = new Store(':memory:')
  t.after(() => store.db.close())
  store.project(dir)
  const chat = store.create(dir, 'custom')
  const main = (type, uuid, ...content) => ({ type, uuid, message: { content } })
  const call = (id) => ({ type: 'tool_use', id, name: 'Bash', input: { command: id } })
  const back = (id) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' })
  const gates = [0, 1, 2, 3].map(() => Promise.withResolvers())
  const runner = new Runner(
    () => {},
    async function* ({ prompt }) {
      const first = await prompt.next()
      yield { type: 'system', subtype: 'init', session_id: 's' }
      yield { ...first.value, isReplay: true, uuid: 'u1' }
      await gates[0].promise
      yield main('assistant', 'a1', call('one'))
      yield main('assistant', 'a2', call('two'))
      yield main('user', 'r1', back('one'))
      await gates[1].promise
      yield main('user', 'r2', back('two'))
      // A subagent's own steps are no place to fork.
      yield { ...main('assistant', 'sub', { type: 'text', text: '子任务' }), parent_tool_use_id: 'two' }
      yield main('assistant', 'a3', call('three'))
      await gates[2].promise
      yield main('user', 'r3', back('three'))
      const next = await prompt.next()
      yield { ...next.value, isReplay: true, uuid: 'u2' }
      yield main('assistant', 'a4', { type: 'text', text: '好了' })
      await gates[3].promise
      yield { type: 'result', subtype: 'success' }
    },
    async () => undefined,
  )
  const until = async (ready, what) => {
    for (let i = 0; !ready(); i++) {
      assert.ok(i < 500, what)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
  const run = runner.run(chat, '开始', cfg)
  await until(() => chat.events[0]?.checkpoint, 'Claude has the prompt')
  assert.equal(runner.steps.has(chat.id), false)
  gates[0].resolve()
  await until(() => chat.events.some((e) => e.id === 'one' && e.state), 'the first call ends')
  // One of two calls made together is still open.
  assert.equal(runner.steps.has(chat.id), false)
  gates[1].resolve()
  await until(() => chat.events.some((e) => e.id === 'three'), 'a third call starts')
  const step = runner.steps.get(chat.id)
  assert.equal(step.at, 'r2')
  for (const fork of [store.branch(chat, 0, step), store.branch(chat, 0, step)]) {
    assert.deepEqual(fork.branch, { session: 's', at: 'r2' })
    assert.equal(fork.status, 'idle')
    assert.deepEqual(
      fork.events.filter((e) => e.kind === 'tool').map((e) => [e.id, e.state]),
      [
        ['one', 'done'],
        ['two', 'done'],
      ],
    )
    assert.deepEqual([fork.events[0].tail, fork.events[0].halted], ['r2', true])
  }
  // The original is untouched, and still at work.
  assert.equal(chat.events[0].halted, undefined)
  assert.equal(chat.status, 'busy')
  runner.steer(chat, '补一句')
  gates[2].resolve()
  await until(() => runner.steps.get(chat.id).at === 'a4', 'it has answered')
  const later = store.branch(chat, 0, runner.steps.get(chat.id))
  assert.equal(later.branch.at, 'a4')
  assert.deepEqual(
    later.events.filter((e) => e.kind === 'user').map((e) => e.text),
    ['开始', '补一句'],
  )
  gates[3].resolve()
  runner.stop(chat.id)
  await run
  assert.equal(runner.steps.has(chat.id), false)
  // A message sent during a turn is part of it, so the turn's own end is still found.
  assert.equal(store.branch(chat, chat.events.length).branch.at, 'a4')
  // A fork nobody wrote in yet goes back to the same session.
  assert.deepEqual(store.branch(later, later.events.length).branch, { session: 's', at: 'a4' })
})
test('projects keep the order they are given', async (t) => {
  const dir = await temp(t)
  const file = path.join(dir, 'chats.db')
  const store = new Store(file)
  for (const name of ['a', 'b', 'c']) store.project('/' + name)
  assert.deepEqual(store.projects, ['/c', '/b', '/a'])
  // One added meanwhile is kept, and one that does not exist is not taken in.
  assert.deepEqual(store.arrange(['/a', '/c', '/nowhere']), ['/a', '/c', '/b'])
  store.db.close()
  const again = new Store(file)
  assert.deepEqual(again.projects, ['/a', '/c', '/b'])
  again.project('/d')
  assert.equal(again.projects[0], '/d')
  again.db.close()
})
test(
  'a turn that leaves a command running goes on when the command ends',
  { timeout: 45000 },
  async (t) => {
    const root = await temp(t)
    const { server, url } = await gateway(undefined, [])
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const chat = { ...sample(), root }
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
    let rested
    const runner = new Runner((c) => {
      const req = c.events.findLast((e) => e.kind === 'request' && !e.reply)
      if (c.status === 'waiting' && req) runner.answer(c, req.id, { action: 'allow' })
      if (c.status === 'done' && c.background?.length) rested ??= structuredClone(c)
    })
    t.signal.addEventListener('abort', () => runner.stop(chat.id))
    await runner.run(chat, '后台运行 2 秒', config)
    assert.equal(rested.events.at(-1).text, '命令已在后台运行')
    assert.deepEqual(
      rested.background.map((task) => [task.text, task.command]),
      [['等一会儿', 'sleep 2']],
    )
    assert.equal(chat.status, 'done', JSON.stringify(chat.events).slice(-1000))
    assert.equal(chat.events.at(-1).text, '后台命令已跑完')
    assert.equal(chat.events.filter((e) => e.kind === 'user').length, 1)
    assert.equal('background' in chat, false)
  },
)
test('background tasks outlast their turn: more turns run beside them, and a stop leaves them', async () => {
  const say = (text) => ({
    type: 'assistant',
    uuid: text,
    message: { content: [{ type: 'text', text }] },
  })
  const init = { type: 'system', subtype: 'init', session_id: 's' }
  const result = { type: 'result', subtype: 'success' }
  const tasks = (...ids) => ({
    type: 'system',
    subtype: 'background_tasks_changed',
    tasks: ids.map((id) => ({ task_id: id, description: id, ambient: id === 'watcher' })),
  })
  const pause = () => new Promise((resolve) => setTimeout(resolve, 20))
  const chat = sample('rest')
  const told = []
  let streams = 0
  let halt
  const runner = new Runner(
    () => {},
    ({ options, prompt }) => {
      streams++
      const feed = (async function* () {
        const echo = (m) => ({ ...m, isReplay: true, uuid: m.uuid ?? 'u1' })
        const start = (await prompt.next()).value
        // First comes an answer to a task that ended with the stream before.
        yield* [init, { ...result, num_turns: 0, origin: { kind: 'task-notification' } }]
        await pause()
        assert.equal(chat.status, 'busy')
        yield* [init, echo(start)]
        yield* [tasks('server', 'build', 'watcher'), say('一'), result]
        // A guess at the next prompt must not close the input under the tasks.
        yield { type: 'prompt_suggestion', suggestion: '接着来' }
        yield* [init, echo((await prompt.next()).value), say('二'), result]
        // Stopped half way.
        yield* [init, echo((await prompt.next()).value), say('三')]
        await halt.promise
        yield { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['x'] }
        // A task ends, and Claude goes on by itself.
        yield tasks('server')
        await pause()
        yield* [init, say('四')]
        await pause()
        yield result
        await new Promise((resolve) =>
          options.abortController.signal.addEventListener('abort', resolve, { once: true }),
        )
      })()
      return Object.assign(feed, {
        interrupt: async () => halt.resolve(),
        cancelAsyncMessage: async (id) => (told.push(['cancel', id]), false),
        setModel: async (model) => told.push(['model', model]),
        setPermissionMode: async (mode) => told.push(['mode', mode]),
        applyFlagSettings: async ({ effortLevel }) => told.push(['effort', effortLevel]),
        stopTask: async (id) => told.push(['stop', id]),
        getTaskOutput: async () => ({ output: '\x1b[32mready\x1b[0m\n' }),
      })
    },
  )
  halt = Promise.withResolvers()
  const over = runner.run(chat, '开始', cfg)
  await pause()
  await pause()
  assert.equal(chat.status, 'done')
  assert.equal(runner.active.has(chat.id), false)
  assert.deepEqual(
    chat.background.map((task) => task.id),
    ['server', 'build'],
  )
  assert.equal(chat.suggestion, '接着来')
  assert.equal(await runner.taskOutput(chat, 'server'), 'ready\n')
  assert.equal(await runner.taskOutput(chat, 'nowhere'), '')
  // Stopping when nothing is said changes nothing.
  runner.stop(chat.id)
  assert.equal(chat.background.length, 2)

  chat.model = 'other'
  chat.effort = 'low'
  await runner.run(chat, '再来', cfg)
  assert.deepEqual(told.splice(0), [
    ['model', 'other'],
    ['effort', 'low'],
    ['mode', chat.mode],
  ])
  assert.equal(chat.status, 'done')
  assert.deepEqual(
    chat.events.map((e) => e.text),
    ['开始', '一', '再来', '二'],
  )
  // Each turn has its own place in the session, to go back to or fork from.
  const [one, two] = chat.events.filter((e) => e.kind === 'user')
  assert.deepEqual([one.tail, two.tail], ['一', '二'])
  assert.ok(two.checkpoint && two.checkpoint !== one.checkpoint)

  const third = runner.run(chat, '第三问', cfg)
  await pause()
  assert.equal(chat.status, 'busy')
  assert.equal(chat.events.at(-1).text, '三')
  runner.stop(chat.id)
  await third
  assert.equal(chat.status, 'idle')
  assert.equal(chat.events.findLast((e) => e.kind === 'user').halted, true)
  assert.equal(chat.events.filter((e) => e.kind === 'notice').length, 0)
  assert.equal(runner.tails.get(chat.id).held, true)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(chat.status, 'busy')
  await pause()
  assert.equal(chat.events.at(-1).text, '四')
  assert.equal(chat.status, 'done')
  assert.equal(streams, 1)

  told.length = 0
  await runner.endTasks(chat, 'server')
  assert.deepEqual(told, [['stop', 'server']])
  // Skipping permissions has to be allowed from the start, so it takes a stream of its own.
  assert.ok(runner.tails.get(chat.id).next)
  chat.mode = 'bypassPermissions'
  assert.equal(runner.tails.get(chat.id).next, undefined)
  // Once read it stays so when the stream closes.
  chat.status = 'idle'
  runner.stop(chat.id, true)
  await over
  assert.equal(chat.status, 'idle')
  assert.equal('background' in chat, false)
  assert.equal(runner.feeds.size + runner.tails.size + runner.active.size, 0)

  // A task that ends just as the turn does: Claude is told after the turn already read as done.
  const late = sample('late')
  const goOn = Promise.withResolvers()
  const again = new Runner(
    () => {},
    async function* ({ prompt }) {
      await prompt.next()
      yield* [init, tasks('build'), tasks(), say('一'), result]
      await goOn.promise
      yield* [init, say('二')]
      await pause()
      yield* [result, { type: 'prompt_suggestion', suggestion: '继续' }]
    },
  )
  const second = again.run(late, '开始', cfg)
  await pause()
  assert.equal(late.status, 'done')
  goOn.resolve()
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(late.status, 'busy')
  assert.equal(again.active.has(late.id), true)
  await second
  assert.equal(late.status, 'done')
  assert.equal(late.events.at(-1).text, '二')
  assert.equal(late.suggestion, '继续')
})
for (const provider of ['local', 'custom'])
  test(
    provider + ' roundtrip and resume against disposable local Messages API',
    { timeout: 45000, skip: provider === 'local' && !cli },
    async (t) => {
      const root = await temp(t)
      const { server, url, requests } = await gateway()
      t.after(() => {
        server.close()
        server.closeAllConnections()
      })
      const chat = { ...sample(), root, provider }
      const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
      const runner = new Runner(
        (c) => {
          if (c.status === 'waiting') {
            const req = c.events.at(-1)
            runner.answer(c, req.id, { action: 'allow', answers: { '选哪个？': '甲' } })
          }
        },
        ({ prompt, options }) => {
          // Keep the real native executable for the local branch but isolate all account settings.
          if (provider === 'local') assert.equal(options.pathToClaudeCodeExecutable, cli)
          return query({
            prompt,
            options: { ...options, ...connection({ ...chat, provider: 'custom' }, config) },
          })
        },
      )
      t.signal.addEventListener('abort', () => runner.stop(chat.id))
      await runner.run(chat, '请让我选择', config)
      assert.equal(chat.status, 'done', JSON.stringify(chat.events).slice(-1000))
      assert.equal(chat.events.at(-1).text, '选择已收到')
      assert.ok(chat.session)
      const session = chat.session
      const bot = { id: 'review', name: 'review', prompt: 'Check the latest roundtrip.' }
      const message = '@review discard-this-message'
      await runner.run(chat, message, config, routeBot(message, [bot]))
      assert.ok(requests.some((r) => JSON.stringify(r.system).includes(bot.prompt)))
      assert.equal(chat.status, 'done', JSON.stringify(chat.events).slice(-1000))
      assert.equal(chat.session, session)
      if (provider === 'custom') {
        const store = new Store(':memory:')
        store.project(root)
        const index = chat.events.findIndex((e) => e.text === message)
        assert.ok(chat.events[index].checkpoint)
        const fork = store.branch(chat, index)
        await runner.run(fork, 'branch-retry-message', config)
        assert.equal(fork.status, 'done', JSON.stringify(fork.events).slice(-600))
        assert.notEqual(fork.session, chat.session)
        const last = JSON.stringify(
          requests.findLast((r) => JSON.stringify(r.messages).includes('branch-retry-message'))
            ?.messages,
        )
        assert.match(last, /请让我选择/)
        assert.doesNotMatch(last, /discard-this-message/)
        store.db.close()
      }
    },
  )

test('undoing a rewind puts back overwritten, deleted and newly created files', async (t) => {
  const { snapshot, seal, edited, putBack } = await import('../src/main/undo.mjs')
  const root = await temp(t)
  const dir = path.join(await temp(t), 'undo')
  await writeFile(path.join(root, 'kept.txt'), 'after claude')
  await writeFile(path.join(root, 'made.txt'), 'made by claude')
  // A rewind would revert kept.txt, delete made.txt and bring gone.txt back.
  const records = snapshot(root, ['kept.txt', path.join(root, 'made.txt'), 'gone.txt'], dir)
  assert.deepEqual(
    records.map((r) => [r.path, r.saved]),
    [
      ['kept.txt', true],
      ['made.txt', true],
      ['gone.txt', false],
    ],
  )
  await writeFile(path.join(root, 'kept.txt'), 'before claude')
  await rm(path.join(root, 'made.txt'))
  await writeFile(path.join(root, 'gone.txt'), 'restored')
  seal(root, records)
  assert.deepEqual(edited(root, records), [])
  await writeFile(path.join(root, 'kept.txt'), 'edited by hand')
  assert.deepEqual(edited(root, records), ['kept.txt'])
  putBack(root, records, dir)
  assert.equal(await readFile(path.join(root, 'kept.txt'), 'utf8'), 'after claude')
  assert.equal(await readFile(path.join(root, 'made.txt'), 'utf8'), 'made by claude')
  await assert.rejects(readFile(path.join(root, 'gone.txt')))
})
test(
  'an undone rewind restores files, resumes the old conversation and keeps checkpoints usable',
  { timeout: 120000 },
  async (t) => {
    const { snapshot, seal, edited, putBack } = await import('../src/main/undo.mjs')
    const root = await temp(t)
    const target = path.join(root, 'new-file.txt')
    const { server, url, requests } = await gateway([], [], target)
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    const config = { ...cfg, url, model: 'claude-sonnet-4-6', dir: path.join(root, 'settings') }
    const chat = { ...sample(), root }
    const runner = new Runner((c) => {
      const req = c.events.findLast((e) => e.kind === 'request' && !e.reply)
      if (c.status === 'waiting' && req) runner.answer(c, req.id, { action: 'allow' })
    })
    await runner.run(chat, 'first prompt', config)
    await runner.run(chat, 'second prompt', config)
    assert.match(await readFile(target, 'utf8'), /checkpoint test/)
    const first = chat.events.find((e) => e.kind === 'user')
    const before = { events: chat.events, session: chat.session, context: chat.context }
    // Rewind to before the first prompt, the way the app does it.
    const preview = await rewindFiles(chat, config, first.checkpoint)
    const records = snapshot(root, preview.filesChanged, path.join(root, 'settings', 'undo'))
    await rewindFiles(chat, config, first.checkpoint, preview)
    seal(root, records)
    await assert.rejects(readFile(target), { code: 'ENOENT' })
    truncate(chat, 0)
    assert.equal(chat.session, undefined)
    // Undo it.
    assert.deepEqual(edited(root, records), [])
    putBack(root, records, path.join(root, 'settings', 'undo'))
    Object.assign(chat, before)
    chat.at = chat.events.findLast((e) => e.kind === 'user' && e.tail).tail
    assert.match(await readFile(target, 'utf8'), /checkpoint test/)
    await runner.run(chat, 'third prompt', config)
    assert.equal(chat.status, 'done', JSON.stringify(chat.events.at(-1)))
    assert.equal(chat.session, before.session)
    const sent = JSON.stringify(
      requests.findLast((r) => JSON.stringify(r.messages).includes('third prompt')).messages,
    )
    assert.match(sent, /first prompt/)
    assert.match(sent, /second prompt/)
    const again = await rewindFiles(chat, config, first.checkpoint)
    assert.ok(again.filesChanged?.length, JSON.stringify(again))
  },
)

test('plan usage keeps the windows that have a share, and is unavailable without plan limits', () => {
  assert.deepEqual(usageWindows({ rate_limits_available: false, rate_limits: null }), {
    available: false,
  })
  assert.deepEqual(
    usageWindows({
      subscription_type: 'max',
      rate_limits_available: true,
      rate_limits: {
        five_hour: { utilization: 23, utilization_precise: 23.4, resets_at: '2026-12-16T15:00:00Z' },
        seven_day: { utilization: 41, resets_at: '2026-12-20T02:00:00Z' },
        seven_day_opus: null,
        seven_day_sonnet: { utilization: null, resets_at: null },
        model_scoped: [{ display_name: 'Fable', utilization: 60, resets_at: null }],
      },
    }),
    {
      available: true,
      plan: 'max',
      windows: [
        { key: 'five_hour', used: 23.4, resets: '2026-12-16T15:00:00Z' },
        { key: 'seven_day', used: 41, resets: '2026-12-20T02:00:00Z' },
        { key: 'model:Fable', model: 'Fable', used: 60, resets: null },
      ],
    },
  )
})

test("a turn's change to a file comes from the copies its file tools kept", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ember-versions-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = path.join(root, '.kept')
  await writeFile(path.join(root, 'a.txt'), 'one\n')
  // A new file has no earlier copy.
  assert.equal(
    keep(dir, root, 't1', { type: 'create', filePath: 'a.txt', originalFile: null }),
    'created',
  )
  await writeFile(path.join(root, 'a.txt'), 'one\ntwo\n')
  assert.equal(keep(dir, root, 't2', { filePath: 'a.txt', originalFile: 'one\n' }), 'edited')
  // An update whose earlier content the SDK left out cannot be shown.
  assert.equal(
    keep(dir, root, 't3', { type: 'update', filePath: 'a.txt', originalFile: null }),
    undefined,
  )
  await writeFile(path.join(root, 'a.txt'), 'changed later\n')
  assert.deepEqual(await versions(dir, 't1', 't2'), {
    previous: undefined,
    current: { text: 'one\ntwo\n' },
  })
  assert.deepEqual(await versions(dir, 't2', 't2'), {
    previous: { text: 'one\n' },
    current: { text: 'one\ntwo\n' },
  })
  await assert.rejects(versions(dir, 't1', 'missing'), /已不存在/)
})
test('Chrome is on as Claude Code has it, and only for a conversation of the local one', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kiln-chrome-'))
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = dir
  try {
    assert.equal(chromeByDefault(), false)
    await writeFile(path.join(dir, '.claude.json'), '{"claudeInChromeDefaultEnabled":true}')
    assert.equal(chromeByDefault(), true)
    await writeFile(path.join(dir, '.claude.json'), '{"claudeInChromeDefaultEnabled":false}')
    assert.equal(chromeByDefault(), false)
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
    await rm(dir, { recursive: true, force: true })
  }
  const given = async (provider, on, job) => {
    let args
    const runner = new Runner(
      () => {},
      async function* ({ options }) {
        args = options.extraArgs
        yield { type: 'system', subtype: 'init', session_id: 'chrome-session' }
        yield { type: 'result', subtype: 'success' }
      },
    )
    runner.chrome = () => on
    await runner.run({ ...sample('chrome'), provider }, 'hello', cfg, job)
    return 'chrome' in args
  }
  assert.equal(await given('custom', true), false)
  // A conversation of the local Claude Code cannot start where that is not installed.
  if (!cli) return
  assert.equal(await given('local', true), true)
  assert.equal(await given('local', false), false)
  const bot = { id: 'b', name: 'b', prompt: 'b', skills: [], servers: [] }
  assert.equal(await given('local', true, { selected: [bot], bot, task: 'hello' }), false)
})
test('Claude uses what Kiln gives it without asking, but runs nothing while planning, and a Bot has none of it', async () => {
  const server = { type: 'sdk', name: 'kiln' }
  const given = async (mode, name, job) => {
    const chat = { ...sample('kiln'), mode }
    let seen, answer
    const runner = new Runner(
      () => {},
      async function* ({ options }) {
        seen = options
        yield { type: 'system', subtype: 'init', session_id: 'kiln-session' }
        if (options.mcpServers?.kiln)
          answer = await options.canUseTool(
            name,
            { command: 'ls' },
            { signal: new AbortController().signal },
          )
        yield { type: 'result', subtype: 'success' }
      },
    )
    runner.tools = () => server
    await runner.run(chat, 'hello', cfg, job)
    assert.equal(
      chat.events.some((e) => e.kind === 'request'),
      false,
    )
    return { seen, answer }
  }
  for (const mode of ['default', 'acceptEdits', 'auto']) {
    const { seen, answer } = await given(mode, 'mcp__kiln__terminal_run')
    assert.equal(seen.mcpServers.kiln, server)
    assert.equal(seen.systemPrompt.append, undefined)
    assert.deepEqual(answer, { behavior: 'allow', updatedInput: { command: 'ls' } })
  }
  assert.equal((await given('plan', 'mcp__kiln__terminal_run')).answer.behavior, 'deny')
  const bot = { id: 'b', name: 'b', prompt: 'b', skills: [], servers: [] }
  const { seen } = await given('default', '', { selected: [bot], bot, task: 'hello' })
  assert.equal(seen.mcpServers.kiln, undefined)
  assert.equal(seen.allowedTools, undefined)
})
test("the user's own instructions go with every turn, a Bot's too, and are read anew each time", async () => {
  const chat = sample('instructed')
  const seen = []
  const runner = new Runner(
    () => {},
    async function* ({ options }) {
      seen.push(options.systemPrompt.append)
      yield { type: 'system', subtype: 'init', session_id: 'instructed-session' }
      yield { type: 'result', subtype: 'success' }
    },
  )
  let text = 'one'
  runner.instructions = async (c) => (c.root === chat.root ? text : 'another project')
  await runner.run(chat, 'hello', cfg)
  text = 'two'
  await runner.run(chat, 'hello', cfg)
  const bot = { id: 'b', name: 'b', prompt: 'b', skills: [], servers: [] }
  await runner.run(chat, 'hello', cfg, { selected: [bot], bot, task: 'hello' })
  text = ''
  await runner.run(chat, 'hello', cfg)
  assert.deepEqual(seen, ['one', 'two', 'two', undefined])
})
test('stopping ends the turn quietly, closes open calls, and marks a prompt Claude never saw', async () => {
  const chat = sample('quiet')
  const runner = new Runner(
    () => {},
    async function* ({ options }) {
      const signal = options.abortController.signal
      yield { type: 'system', subtype: 'init', session_id: 'quiet-session' }
      if (chat.events.length < 3) {
        yield { type: 'user', isReplay: true, uuid: 'prompt-1', message: { content: '读文件' } }
        yield {
          type: 'assistant',
          uuid: 'a1',
          message: {
            content: [{ type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: 'x' } }],
          },
        }
      }
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    },
  )
  const first = runner.run(chat, '读文件', cfg)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const tool = chat.events.find((e) => e.kind === 'tool')
  assert.equal(typeof tool.time, 'number')
  runner.stop(chat.id)
  await first
  assert.equal(chat.status, 'idle')
  assert.equal(
    chat.events.some((e) => e.kind === 'notice'),
    false,
  )
  assert.equal(tool.state, 'stopped')
  assert.equal(chat.events[0].checkpoint, 'prompt-1')
  // Stopped before the prompt was echoed: it gets a local mark, and rewinding it touches no files.
  const second = runner.run(chat, '再来', cfg)
  await new Promise((resolve) => setTimeout(resolve, 20))
  runner.stop(chat.id)
  await second
  const turn = chat.events.findLast((e) => e.kind === 'user')
  assert.match(turn.checkpoint, /^unsent:/)
  assert.equal(turn.halted, true)
  assert.deepEqual(await rewindFiles(chat, cfg, turn.checkpoint), {
    canRewind: false,
    filesChanged: [],
    untracked: true,
  })
})
test('a finished turn reads as done at once, then picks up the suggested next prompt', async () => {
  const chat = sample('suggest')
  let release
  let hold = true
  const runner = new Runner(
    () => {},
    async function* ({ options, prompt }) {
      await prompt.next()
      assert.equal(options.promptSuggestions, true)
      yield {
        type: 'assistant',
        uuid: 'r' + chat.events.length,
        message: { content: [{ type: 'text', text: 'ok' }] },
      }
      yield { type: 'result', subtype: 'success' }
      const signal = options.abortController.signal
      // The second turn's suggestion never comes; the next send cuts the wait short.
      if (!hold)
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      else await new Promise((resolve) => (release = resolve))
      yield { type: 'prompt_suggestion', suggestion: '接着写测试' }
    },
  )
  const first = runner.run(chat, '开始', cfg)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(chat.status, 'done')
  assert.equal(runner.active.has(chat.id), false)
  release()
  await first
  assert.equal(chat.suggestion, '接着写测试')
  hold = false
  const second = runner.run(chat, '继续', cfg)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(chat.suggestion, undefined)
  assert.equal(runner.tails.has(chat.id), true)
  hold = true
  const third = runner.run(chat, '再继续', cfg)
  await second
  assert.equal(chat.events.filter((e) => e.kind === 'notice').length, 0)
  await new Promise((resolve) => setTimeout(resolve, 20))
  release()
  await third
  assert.equal(chat.status, 'done')
  assert.equal(chat.events.filter((e) => e.kind === 'user').length, 3)
})

test('a page gets what it is made of, nothing else of the project, and is loaded again on a change', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kiln-page-'))
  try {
    const root = path.join(dir, 'project')
    await mkdir(path.join(root, 'out/assets'), { recursive: true })
    await mkdir(path.join(root, '.hidden'))
    await writeFile(path.join(root, 'out/index.html'), '<script src="/assets/a.js"></script>')
    await writeFile(path.join(root, 'out/assets/a.js'), 'one')
    await writeFile(path.join(root, '.hidden/b.js'), 'hidden')
    await writeFile(path.join(root, 'notes.txt'), 'private')
    await writeFile(path.join(dir, 'outside.js'), 'outside')
    await symlink(path.join(root, 'notes.txt'), path.join(root, 'link.js'))
    await symlink(path.join(dir, 'outside.js'), path.join(root, 'away.js'))
    const pages = new Pages()
    const load = async (url) => new Response(await readFile(new URL(url)))
    const { url, stale } = await pages.open(root, 'out/index.html', false)
    assert.equal(stale, false)
    const get = (to, base = url) => pages.serve(new Request(new URL(to, base)), load)
    const top = await get(url)
    assert.equal(top.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.match(top.headers.get('content-security-policy'), /connect-src http: https:/)
    // Named from the site's own top folder.
    assert.equal(await (await get('/assets/a.js')).text(), 'one')
    for (const other of ['/notes.txt', '/.hidden/b.js', '/link.js', '/away.js', '/%2e%2e%2foutside.js'])
      assert.equal((await get(other)).status, 404, other)
    assert.equal((await get('/out/index.html', 'kiln-page://unknown/')).status, 404)
    // A page that is itself source names the file that has to be built.
    assert.equal((await pages.open(root, 'out/index.html')).source, undefined)
    assert.equal((await get('main.tsx')).status, 404)
    assert.equal((await pages.open(root, 'out/index.html')).source, 'main.tsx')
    assert.equal((await pages.open(root, 'out/index.html')).stale, false)
    await writeFile(path.join(root, 'out/assets/a.js'), 'two')
    await utimes(path.join(root, 'out/assets/a.js'), 1, 1)
    assert.equal((await pages.open(root, 'out/index.html')).stale, true)
    await assert.rejects(pages.open(root, 'notes.txt'), { message: '只能预览 HTML 文件' })
    await assert.rejects(pages.open(root, '../outside.html'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a conversation takes over the name Claude Code gives its session, unless the user named it', async () => {
  const long = '帮我看一下这个项目里的登录页面为什么会一直转圈，怎么点都进不去，然后把它修好'
  let title
  const seen = []
  const runner = new Runner(
    () => {},
    async function* ({ prompt }) {
      await prompt.next()
      yield { type: 'system', subtype: 'init', session_id: 'own', model: 'm' }
      seen.push(chat.title)
      // The name is there before the answer is.
      title = '登录页一直转圈'
      yield { type: 'assistant', uuid: 'a', message: { content: [{ type: 'text', text: 'ok' }] } }
      seen.push(chat.title)
      yield { type: 'result', subtype: 'success' }
      yield { type: 'prompt_suggestion', suggestion: '' }
    },
    async (session) => ({ summary: long, customTitle: session === 'own' ? title : undefined }),
  )
  const chat = { ...sample('named'), title: '新对话', events: [] }
  await runner.run(chat, long, cfg)
  assert.deepEqual(seen, [long.slice(0, 36), '登录页一直转圈'])

  const of = (patch) => ({ session: 's', events: [{ kind: 'user', text: long }], ...patch })
  const info = async () => ({ customTitle: '自动的名字' })
  const after = async (chat, get = info) => (await entitle(chat, get), chat.title)
  // Conversations from before this are renamed too, those without a text as well.
  assert.equal(await after(of({ title: long.slice(0, 36) })), '自动的名字')
  assert.equal(await after(of({ title: '图片', events: [{ kind: 'user', text: '' }] })), '自动的名字')
  // Not one the user named, be it after its first message, nor a fork.
  assert.equal(await after(of({ title: '我起的' })), '我起的')
  assert.equal(await after(of({ title: long.slice(0, 36), named: true })), long.slice(0, 36))
  assert.equal(
    await after(of({ title: long.slice(0, 36) + '（分叉）' })),
    long.slice(0, 36) + '（分叉）',
  )
  // Without a name of its own, or without a record, a session keeps the first sentence.
  assert.equal(
    await after(of({ title: long.slice(0, 36) }), async () => ({ summary: long })),
    long.slice(0, 36),
  )
  assert.equal(
    await after(of({ title: long.slice(0, 36) }), async () => Promise.reject(Error())),
    long.slice(0, 36),
  )
  // Renamed while the name was being read.
  const chat2 = of({ title: long.slice(0, 36) })
  const slow = async () => ((chat2.title = '刚改的'), { customTitle: '自动的名字' })
  assert.equal(await after(chat2, slow), '刚改的')
})

test('comments go under the words they are about, after what was typed', () => {
  const notes = [
    { quote: '第一行\n第二行', text: '为什么？' },
    { quote: '另一处', text: '删掉' },
  ]
  assert.equal(
    withNotes(' /review 都改 ', notes),
    '/review 都改\n\n评论 1：\n> 第一行\n> 第二行\n\n为什么？\n\n评论 2：\n> 另一处\n\n删掉',
  )
  assert.equal(withNotes('', notes.slice(1)), '评论 1：\n> 另一处\n\n删掉')
  assert.equal(withNotes(' 继续 ', []), '继续')
})
