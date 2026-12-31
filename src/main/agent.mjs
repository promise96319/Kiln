import { query, getSessionInfo, getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { expire } from './store.mjs'
import { keep } from './files.mjs'
import { own, harmless } from './tools.mjs'
import { t, either } from '../shared/i18n.mjs'

const binary = process.platform === 'win32' ? 'claude.exe' : 'claude'
export const cli = [
  path.join(homedir(), '.local', 'bin'),
  ...(process.env.PATH ?? '').split(path.delimiter),
]
  .filter((p) => path.isAbsolute(p))
  .map((p) => path.join(p, binary))
  .find((p) => existsSync(p))

export const home = () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
// Whether Claude Code is set to work in Chrome by default. Its own setting only counts in a terminal and
// in VS Code; started by another program, it has to be told each time.
export function chromeByDefault() {
  const dir = process.env.CLAUDE_CONFIG_DIR || homedir()
  try {
    return (
      JSON.parse(readFileSync(path.join(dir, '.claude.json'), 'utf8')).claudeInChromeDefaultEnabled ===
      true
    )
  } catch {
    return false
  }
}
// Remove one session's transcript, subagent transcripts and file checkpoints from a
// Claude config directory. Missing files are fine: the SDK may have cleaned them up already.
export async function forget(dir, session) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session ?? '')) return
  const projects = path.join(dir, 'projects')
  const targets = (await readdir(projects).catch(() => [])).flatMap((name) => [
    path.join(projects, name, session + '.jsonl'),
    path.join(projects, name, session),
  ])
  targets.push(path.join(dir, 'file-history', session))
  await Promise.all(targets.map((t) => rm(t, { recursive: true, force: true })))
}

// Resolves once a session's transcript holds the message, which reaches the disk a moment after the
// stream; a fork that starts from it before then fails. Gives up after a few seconds.
export async function written(dir, session, uuid) {
  const projects = path.join(dir, 'projects')
  for (let i = 0; i < 25; i++) {
    for (const name of await readdir(projects).catch(() => [])) {
      const text = await readFile(path.join(projects, name, session + '.jsonl'), 'utf8').catch(() => '')
      if (text.includes('"uuid":"' + uuid + '"')) return true
    }
    await new Promise((done) => setTimeout(done, 200))
  }
  return false
}

const texts = (message) =>
  typeof message?.content === 'string'
    ? message.content
    : Array.isArray(message?.content) && !message.content.some((b) => b.type === 'tool_result')
      ? message.content
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
      : ''
// Conversations saved before SDK message ids were recorded cannot be edited or rewound.
// Recover the ids by matching each stored prompt, in order, against the SDK transcript.
export function backfill(chat, messages) {
  const main = messages.filter((m) => !m.parent_tool_use_id && m.type !== 'system')
  const turns = chat.events.filter((e) => e.kind === 'user' && !unsent(e.checkpoint))
  const starts = []
  for (const turn of turns) {
    const text = turn.text?.trim()
    const start = main.findIndex(
      (m, i) =>
        i > (starts.at(-1) ?? -1) &&
        m.type === 'user' &&
        (turn.checkpoint ? m.uuid === turn.checkpoint : text && texts(m.message).includes(text)),
    )
    if (start < 0) break
    starts.push(start)
  }
  let changed = false
  for (const [i, start] of starts.entries()) {
    // A turn ends right before the next stored prompt; only the final stored turn runs to the end.
    const end = starts[i + 1] ?? (i === turns.length - 1 ? main.length : start + 1)
    const turn = turns[i]
    if (!turn.checkpoint || (!turn.tail && end - 1 > start)) changed = true
    turn.checkpoint ??= main[start].uuid
    if (end - 1 > start) turn.tail ??= main[end - 1].uuid
  }
  return changed
}
// The arguments of some tool calls, as the SDK transcript keeps them in full. The copy in the
// conversation is cut at 16000 characters, which a Write of a whole file easily passes.
export async function toolInputs(chat, ids) {
  const found = new Map()
  if (!chat.session) return found
  const messages = await getSessionMessages(chat.session).catch(() => [])
  for (const m of messages)
    if (m.type === 'assistant' && Array.isArray(m.message?.content))
      for (const b of m.message.content)
        if (b.type === 'tool_use' && ids.includes(b.id)) found.set(b.id, b.input)
  return found
}
export async function recover(chat) {
  if (chat.provider !== 'local' || !chat.session || chat.branch) return false
  if (!chat.events.some((e) => e.kind === 'user' && !e.checkpoint)) return false
  return backfill(chat, await getSessionMessages(chat.session))
}

// What a conversation is called until it has a better name: the start of its first message.
const opening = (text) => text.split('\n')[0].slice(0, 36)
// Claude Code names a session by itself, from its first message and soon after it. Takes that name
// over, unless the user has given the conversation one. Says whether the title changed.
export async function entitle(chat, info = getSessionInfo) {
  const first = chat.events.find((e) => e.kind === 'user')
  const unnamed = () =>
    !chat.named &&
    (opening(first.text) ? chat.title === opening(first.text) : either(chat.title, '图片')) // i18n: zh
  if (!chat.session || !first || !unnamed()) return false
  const title = (await info(chat.session).catch(() => undefined))?.customTitle?.trim().slice(0, 100)
  // It may have been renamed meanwhile.
  if (!title || title === chat.title || !unnamed()) return false
  chat.title = title
  return true
}

export function endpoint(value) {
  const url = new URL(value.trim() || 'https://api.anthropic.com')
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
  )
    throw Error(t('请使用 HTTPS 地址或本机 HTTP 地址'))
  return url.href.replace(/\/+$/, '')
}
export function connection(chat, config) {
  const env = { ...process.env }
  delete env.CLAUDECODE
  delete env.ELECTRON_RUN_AS_NODE
  if (chat.provider === 'custom') {
    if (!config?.key || !config.model) throw Error(t('请在设置中配置 API Key 和模型'))
    for (const k of Object.keys(env))
      if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDE_CONFIG_DIR)/i.test(k)) delete env[k]
    Object.assign(env, {
      ANTHROPIC_BASE_URL: endpoint(config.url),
      ANTHROPIC_API_KEY: config.key,
      CLAUDE_CONFIG_DIR: config.dir,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    })
    return {
      env,
      model: chat.model || config.model,
      // Set by the interface tests; without it the SDK runs its own copy, which the packaged app lacks.
      pathToClaudeCodeExecutable: process.env.KILN_TEST_CLI,
      settingSources: [],
      strictMcpConfig: true,
    }
  }
  if (chat.provider !== 'local') throw Error(t('未支持的 Agent'))
  if (!cli) throw Error(t('未找到本机 Claude Code，请安装原生 CLI 或选择自定义 API'))
  return {
    env,
    model: chat.model || undefined,
    pathToClaudeCodeExecutable: cli,
    settingSources: ['user', 'project', 'local'],
  }
}
// The option that gives a session Claude's browser tools. They need a claude.ai login.
const inChrome = (chat, on) => (on && chat.provider === 'local' ? { chrome: null } : {})
// Keep the input stream open for control requests without submitting a model prompt.
async function control(chat, config, options, run) {
  const abortController = new AbortController()
  const timer = setTimeout(() => abortController.abort(), 30000)
  const idle = Promise.withResolvers()
  const stream = async function* () {
    await idle.promise
  }
  let probe
  try {
    probe = query({
      prompt: stream(),
      options: {
        ...connection(chat, config),
        cwd: chat.root,
        ...options,
        abortController,
        // i18n: zh, for Claude
        canUseTool: async () => deny('仅执行 SDK 控制请求'),
      },
    })
    await probe.initializationResult()
    return await run(probe)
  } finally {
    clearTimeout(timer)
    idle.resolve()
    probe?.close()
  }
}

// The SDK exposes file checkpointing as a control method, not a slash command. Claude Code names its own
// skills in `skills`; whatever the user, a project or a plugin adds counts as one too, MCP prompts aside.
export function commandRows(query, commands, names = [], terminal = [], skills = []) {
  const rows = new Map()
  const added = (c) => !c.builtin && !c.name.startsWith('mcp__') && !c.name.endsWith(' (MCP)')
  const row = (c, skill) => ({ ...c, terminal: terminal.includes(c.name), skill })
  for (const c of commands) rows.set(c.name, row(c, skills.includes(c.name) || added(c)))
  for (const name of names)
    if (!rows.has(name)) rows.set(name, row({ name, description: '' }, skills.includes(name)))
  for (const c of commands)
    for (const alias of c.aliases ?? []) {
      if (!rows.has(alias)) rows.set(alias, { ...rows.get(c.name), name: alias, aliasOf: c.name })
    }
  if (typeof query.rewindFiles === 'function' && !rows.has('rewind'))
    rows.set('rewind', { name: 'rewind', builtin: true, description: t('从检查点恢复对话或文件') })
  return [...rows.values()]
}

export function contextUsage(chat, config, chrome = false) {
  if (!chat.session) throw Error(t('没有会话记录'))
  const options = { resume: chat.session, persistSession: false, extraArgs: inChrome(chat, chrome) }
  return control(chat, config, options, async (probe) => {
    const { categories, totalTokens, rawMaxTokens, maxTokens, mcpTools, skills, systemTools } =
      await probe.getContextUsage({ detail: 'full' })
    const details = (list = []) =>
      list.map(({ name, tokens, serverName }) => ({
        name: serverName ? serverName + ' · ' + name : name,
        tokens,
      }))
    return {
      categories,
      totalTokens,
      limit: rawMaxTokens || maxTokens,
      groups: {
        系统工具: details(systemTools),
        // i18n: zh, a key the context panel names
        'MCP 工具': details(mcpTools),
        Skills: details(skills?.skillFrontmatter),
      },
    }
  })
}
// The plan's usage windows, the data behind /usage. Only a claude.ai login has them; an API key or a
// gateway does not. The SDK marks this call experimental, so a missing method reads as unavailable.
export function planUsage(chat, config) {
  if (chat.provider !== 'local') return Promise.resolve({ available: false })
  return control(chat, config, { persistSession: false }, async (probe) => {
    const ask = probe.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET
    if (typeof ask !== 'function') return { available: false }
    return usageWindows(await ask.call(probe, { skipBehaviors: true }))
  })
}
export function usageWindows(data) {
  const limits = data?.rate_limits
  if (!data?.rate_limits_available || !limits) return { available: false }
  // Named by the renderer, in the interface language: five_hour, seven_day, or a weekly model window.
  const row = (key, w, model) =>
    w && typeof w.utilization === 'number'
      ? {
          key,
          ...(model ? { model } : {}),
          used: w.utilization_precise ?? w.utilization,
          resets: w.resets_at ?? null,
        }
      : null
  const windows = [
    row('five_hour', limits.five_hour),
    row('seven_day', limits.seven_day),
    row('seven_day_opus', limits.seven_day_opus, 'Opus'),
    row('seven_day_sonnet', limits.seven_day_sonnet, 'Sonnet'),
    ...(limits.model_scoped ?? []).map((m) => row('model:' + m.display_name, m, m.display_name)),
  ].filter(Boolean)
  return { available: windows.length > 0, plan: data.subscription_type ?? null, windows }
}
export function catalog(chat, config, chrome = false) {
  const options = { persistSession: false, extraArgs: inChrome(chat, chrome) }
  return control(chat, config, options, async (probe) => {
    const [models, commands, loaded] = await Promise.all([
      probe.supportedModels(),
      probe.supportedCommands(),
      // Only this lists which of Claude Code's own commands are skills before a conversation starts.
      probe.reloadSkills?.().catch(() => undefined),
    ])
    const skills = loaded?.skills.map((s) => s.name)
    return {
      models: chat.provider === 'local' ? models : [],
      commands: commandRows(probe, commands, [], [], skills),
    }
  })
}

// How many lines an edit adds and removes, read from the tool call itself. Lines an edit repeats
// at its start and end only locate it in the file, so they are not counted.
export function delta(name, input) {
  const lines = (text) => {
    const list = typeof text === 'string' && text ? text.split('\n') : []
    if (list.at(-1) === '') list.pop()
    return list
  }
  const pairs =
    name === 'Write'
      ? [[[], lines(input?.content)]]
      : name === 'Edit'
        ? [[lines(input?.old_string), lines(input?.new_string)]]
        : name === 'MultiEdit' && Array.isArray(input?.edits)
          ? input.edits.map((e) => [lines(e?.old_string), lines(e?.new_string)])
          : undefined
  if (!pairs) return {}
  let added = 0
  let removed = 0
  for (const [before, after] of pairs) {
    const short = Math.min(before.length, after.length)
    let head = 0
    while (head < short && before[head] === after[head]) head++
    let tail = 0
    while (tail < short - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++
    added += after.length - head - tail
    removed += before.length - head - tail
  }
  return { added, removed }
}

export function checkpoint(chat, uuid) {
  const index = chat.events.findIndex((e) => e.kind === 'user' && e.checkpoint === uuid)
  if (!uuid || index < 0 || (!chat.session && !unsent(uuid))) throw Error(t('没有对应的会话检查点'))
  return { index, turn: chat.events[index] }
}

// The mark of a prompt that was stopped before Claude saw it. Nothing ran for it, so it has no files
// to restore and no place in the SDK transcript.
export const unsent = (uuid) => typeof uuid === 'string' && uuid.startsWith('unsent:')
// After a move, Claude Code still tracks the files it changed in the old folder, by paths that now name
// files in the new one. Those it has not edited since the move are not its own, so they are left out.
function strays(chat, files) {
  if (!chat.events.some((e) => e.away)) return []
  const real = (file) => {
    const full = path.resolve(chat.root, file)
    try {
      return path.join(realpathSync(path.dirname(full)), path.basename(full))
    } catch {
      return full
    }
  }
  const own = new Set(
    chat.events
      .filter(
        (e) => e.kind === 'tool' && !e.away && e.file && ['Write', 'Edit', 'MultiEdit'].includes(e.name),
      )
      .map((e) => real(e.file)),
  )
  return files.filter((file) => !own.has(real(file)))
}
// Keeps files as they are while something else runs.
async function sparing(files, run) {
  const held = files.map((file) =>
    existsSync(file) ? { file, data: readFileSync(file), mode: statSync(file).mode } : { file },
  )
  try {
    return await run()
  } finally {
    for (const { file, data, mode } of held)
      if (data) writeFileSync(file, data, { mode })
      else rmSync(file, { force: true })
  }
}
export function rewindFiles(chat, config, uuid, expected) {
  const { turn } = checkpoint(chat, uuid)
  // A turn from before a move worked in another folder; see rebase in store.mjs.
  if (unsent(uuid) || turn.away)
    return Promise.resolve({ canRewind: false, filesChanged: [], untracked: true })
  return control(
    chat,
    config,
    { resume: chat.session, enableFileCheckpointing: true },
    async (probe) => {
      const preview = await probe.rewindFiles(uuid, { dryRun: true })
      // A turn recorded without file checkpointing has nothing to restore; that is not a failure.
      if (!preview.canRewind && !expected && /no file checkpoint/i.test(preview.error ?? ''))
        return { canRewind: false, filesChanged: [], untracked: true }
      if (!preview.canRewind) throw Error(preview.error || t('SDK 无法恢复此文件检查点'))
      const spared = strays(chat, preview.filesChanged ?? []).map((f) => path.resolve(chat.root, f))
      if (spared.length)
        preview.filesChanged = preview.filesChanged.filter(
          (f) => !spared.includes(path.resolve(chat.root, f)),
        )
      if (!expected) return preview
      if (!preview.filesChanged?.length || JSON.stringify(preview) !== JSON.stringify(expected))
        throw Error(t('变更范围已更新，请重新预览'))
      const result = await sparing(spared, () => probe.rewindFiles(uuid, { dryRun: false }))
      if (!result.canRewind) throw Error(result.error || t('文件恢复失败'))
      if (result.skippedLinks)
        throw Error(
          t('部分文件已恢复，SDK 跳过了 {count} 个路径，请检查文件。', { count: result.skippedLinks }),
        )
      return result
    },
  )
}

export async function gatewayModels(config) {
  const base = endpoint(config.url)
  const response = await fetch(base + '/v1/models', {
    headers: { 'x-api-key': config.key, 'anthropic-version': '2023-06-01' },
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  })
  if (!response.ok)
    throw Error(t('模型列表请求失败（{status}），可手动输入模型 ID', { status: response.status }))
  const body = await response.json()
  if (!Array.isArray(body.data)) throw Error(t('此服务未返回模型列表，可手动输入模型 ID'))
  return body.data
    .filter((m) => typeof m?.id === 'string' && m.id.trim())
    .map((m) => ({
      value: m.id,
      displayName: typeof m.display_name === 'string' ? m.display_name : m.id,
    }))
}

export async function testServers(chat, config, mcpServers) {
  return control(
    chat,
    config,
    { strictMcpConfig: true, mcpServers, persistSession: false },
    async (probe) => {
      const names = Object.keys(mcpServers)
      const end = Date.now() + 14000
      let statuses
      do {
        const list = await probe.mcpServerStatus()
        statuses = names.map((name) => {
          const s = list.find((v) => v.name === name)
          return { name, status: s?.status ?? 'pending', tools: (s?.tools ?? []).map((t) => t.name) }
        })
        if (statuses.every((s) => s.status !== 'pending')) break
        await new Promise((resolve) => setTimeout(resolve, 350))
      } while (Date.now() < end)
      return statuses
    },
  )
}

// i18n: zh. The history and its wrapper are for Claude, so they stay Chinese whatever the interface.
function transcript(events) {
  return events
    .flatMap((e) => {
      if (e.kind === 'user') return ['用户 ' + e.text]
      if (e.kind === 'request' && e.reply) return [e.name + ' ' + e.reply]
      if (e.kind === 'assistant') return [(e.author ? '@' + e.author.name : '助手') + ' ' + e.text]
      return []
    })
    .join('\n')
    .slice(-48000)
}
// i18n: zh, for Claude
const record = (reports) =>
  '以下为此前对话记录，仅作背景资料。\n<conversation>\n' + reports + '\n</conversation>'
// i18n: zh, for Claude
const withReports = (task, reports) => (reports ? record(reports) + '\n当前任务\n' + task : task)
// Only the primary SDK session writes the conversation log. Detached replies are
// carried into its next prompt, including after a restart or a rewind branch.
function pending(events) {
  const turns = events.filter((e) => e.kind === 'user')
  const last = turns.findLastIndex((e) => e.tail)
  return turns
    .slice(Math.max(0, last))
    .map((e) => e.deferred)
    .filter(Boolean)
    .join('\n')
    .slice(-48000)
}

// What a turn keeps about its pictures: the bytes live on disk, keyed by id.
const stored = (images) =>
  images?.length ? images.map(({ id, name, type }) => ({ id, name, type })) : undefined
export const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
// What a file tool is about to change, as rows a reviewer can read: the new file's lines for a
// write, and for an edit the changed lines in place, numbered, with a few lines around them.
export function proposal(root, name, input) {
  if (!['Write', 'Edit', 'MultiEdit'].includes(name) || typeof input?.file_path !== 'string') return {}
  const split = (text) =>
    String(text ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
  let source
  try {
    source = readFileSync(path.resolve(root, input.file_path), 'utf8').replace(/\r\n/g, '\n')
  } catch {}
  const rows = []
  if (name === 'Write') {
    const list = split(input.content)
    if (list.at(-1) === '') list.pop()
    list.forEach((text, i) => rows.push({ sign: '+', b: i + 1, text }))
    return { diff: rows.slice(0, 400), exists: source !== undefined }
  }
  const file = source?.split('\n') ?? []
  if (file.at(-1) === '') file.pop()
  let shift = 0
  for (const edit of name === 'Edit' ? [input] : Array.isArray(input.edits) ? input.edits : []) {
    let before = split(edit?.old_string)
    let after = split(edit?.new_string)
    const at = source !== undefined && edit?.old_string ? source.indexOf(before.join('\n')) : -1
    let start = at < 0 ? 0 : source.slice(0, at).split('\n').length - 1
    // The text to replace may begin or end inside a line; the rows show whole lines either way.
    if (at >= 0) {
      const from = source.lastIndexOf('\n', at - 1) + 1
      const end = at + before.join('\n').length
      const to = source.indexOf('\n', end) < 0 ? source.length : source.indexOf('\n', end)
      after = (source.slice(from, at) + after.join('\n') + source.slice(end, to)).split('\n')
      before = source.slice(from, to).split('\n')
    }
    // Lines the two sides share at either end did not change, so they count as surroundings.
    let head = 0
    while (head < Math.min(before.length, after.length) - 1 && before[head] === after[head]) head++
    let tail = 0
    while (
      tail < Math.min(before.length, after.length) - head - 1 &&
      before.at(-1 - tail) === after.at(-1 - tail)
    )
      tail++
    before = before.slice(head, before.length - tail)
    after = after.slice(head, after.length - tail)
    start += head
    if (rows.length) rows.push({ gap: true })
    const around = (from, to) => {
      for (let i = Math.max(0, from); i < Math.min(file.length, to); i++)
        rows.push({ sign: ' ', a: i + 1, b: i + 1 + shift, text: file[i] })
    }
    if (at >= 0) around(start - 3, start)
    before.forEach((text, i) => rows.push({ sign: '-', a: start + i + 1, text }))
    after.forEach((text, i) => rows.push({ sign: '+', b: start + i + 1 + shift, text }))
    shift += after.length - before.length
    if (at >= 0) around(start + before.length, start + before.length + 3)
  }
  return rows.length ? { diff: rows.slice(0, 400), exists: source !== undefined } : {}
}
// The task list Claude keeps while it works. Its calls update the list instead of showing as tools.
function plan(chat, turn, block, creating) {
  const input = block.input ?? {}
  const status = (v) => (['pending', 'in_progress', 'completed'].includes(v) ? v : 'pending')
  if (block.name === 'TodoWrite' && Array.isArray(input.todos))
    chat.tasks = input.todos.map((t, i) => ({
      id: String(i + 1),
      text: String(t?.content ?? ''),
      doing: t?.activeForm,
      status: status(t?.status),
    }))
  else if (block.name === 'TaskCreate') {
    const task = {
      id: String((chat.tasks?.length ?? 0) + 1),
      text: String(input.subject ?? ''),
      doing: input.activeForm,
      status: 'pending',
    }
    chat.tasks = [...(chat.tasks ?? []), task]
    creating.set(block.id, task)
  } else if (block.name === 'TaskUpdate') {
    const task = chat.tasks?.find((t) => t.id === String(input.taskId))
    if (!task) return true
    if (input.status === 'deleted') chat.tasks = chat.tasks.filter((t) => t !== task)
    else {
      if (input.status) task.status = status(input.status)
      if (typeof input.subject === 'string') task.text = input.subject
      if (typeof input.activeForm === 'string') task.doing = input.activeForm
    }
  } else return false
  turn.todos = chat.tasks.map((t) => ({ ...t }))
  return true
}
const deny = (message) => ({ behavior: 'deny', message })
export class Runner {
  // Where file tools' before and after copies are kept, one folder per conversation.
  versions
  // Whether new streams may work in the user's Chrome. A Bot has only the tools it was given.
  chrome = () => false
  // What Claude can do in Kiln itself (tools.mjs), for a conversation.
  tools = () => undefined
  // The user's own instructions for a conversation (instructions.mjs), as text.
  instructions = async () => ''
  active = new Map()
  approvals = new Map()
  teams = new Map()
  // Turns that are over but whose stream stays open: for the suggested next prompt, or for as long as
  // tasks run in the background, which end with it. cut() ends one at once and resolves when it has
  // wound down. held says that it is there for tasks; next() then runs another turn on the same stream,
  // and is missing when that takes a new one. adapt() passes on a changed model, effort or mode.
  tails = new Map()
  // How to stop a running turn without its background tasks: returns whether it could.
  brakes = new Map()
  // The SDK query of each chat with an open stream.
  feeds = new Map()
  // The open input of each running chat, for messages sent while it runs.
  inputs = new Map()
  // The last point of each running turn with no call left open, where a fork can start: the SDK
  // message there and the conversation up to it.
  steps = new Map()
  constructor(notify, invoke = query, info = getSessionInfo) {
    this.notify = notify
    this.invoke = invoke
    this.info = info
  }
  // Ends the turn. What runs in the background goes on, unless all is to end.
  stop(id, all = false) {
    const tail = this.tails.get(id)
    if (!all) {
      if (tail?.held) return this.dismiss(id)
      if (this.brakes.get(id)?.()) return
    }
    this.active.get(id)?.abort()
    void tail?.cut()
  }
  dismiss(id) {
    for (const item of this.approvals.values())
      if (item.chat.id === id) item.complete({ action: 'cancel' })
  }
  // Stops one background task, or all of them.
  async endTasks(chat, id) {
    const feed = this.feeds.get(chat.id)
    const ids = (chat.background ?? []).map((task) => task.id).filter((task) => !id || task === id)
    await Promise.all(ids.map((task) => feed?.stopTask(task)))
  }
  // The end of what a background command has printed. Subagents have nothing to show.
  async taskOutput(chat, id) {
    if (!chat.background?.some((task) => task.id === id)) return ''
    const answer = await this.feeds
      .get(chat.id)
      ?.getTaskOutput?.(id)
      .catch(() => undefined)
    return stripVTControlCharacters(answer?.output ?? '')
  }
  // Hands a message to the turn in progress: Claude reads it after the step it is on, without
  // starting over. Returns false when this run cannot take one, so the caller can queue it instead.
  steer(chat, text, images = []) {
    const input = this.inputs.get(chat.id)
    if (!input) return false
    const event = { kind: 'user', text, time: Date.now(), images: stored(images), steer: 'pending' }
    chat.events.push(event)
    input.push(event, images)
    this.notify(chat)
    return true
  }
  answer(chat, id, decision) {
    for (const [worker, child] of this.teams.get(chat.id) ?? []) {
      if (worker.approvals.has(id)) return worker.answer(child, id, decision)
    }
    const item = this.approvals.get(id)
    if (!item || item.chat !== chat) throw Error(t('此请求已失效'))
    item.complete(decision)
  }
  ask(chat, name, input, signal, toolId, suggestions = []) {
    const id = randomUUID()
    // What "always allow" would add, in the words the CLI uses for permission rules.
    const always = suggestions
      .flatMap(
        (s) =>
          s.rules?.map((r) => r.toolName + (r.ruleContent ? '(' + r.ruleContent + ')' : '')) ??
          (s.mode ? [t('切换到 {mode} 模式', { mode: s.mode })] : s.directories ? s.directories : []),
      )
      .join(t('、'))
    const event = {
      kind: 'request',
      id,
      name,
      input,
      toolId,
      always: always || undefined,
      ...proposal(chat.root, name, input),
    }
    chat.events.push(event)
    return new Promise((resolve) => {
      const cancel = () => complete({ action: 'cancel' })
      const complete = ({ action, answers, message, mode }) => {
        if (!this.approvals.has(id)) return
        const forever = action === 'always' && !!always
        const ok = action === 'allow' || forever
        const question = name === 'AskUserQuestion'
        if (
          ok &&
          question &&
          !input.questions?.every(
            (q) => typeof answers?.[q.question] === 'string' && answers[q.question].trim(),
          )
        )
          throw Error(t('请回答所有问题'))
        // i18n: zh. The reply is stored as a fixed Chinese mark, read by the history sent to Claude
        // and translated by the card that shows it.
        event.reply = ok
          ? question
            ? Object.values(answers).join(' · ')
            : forever
              ? '已始终允许'
              : '已批准'
          : message || (action === 'cancel' ? '已取消' : '已拒绝')
        if (question && ok) event.answers = answers
        // An approval can also change how the rest of the run asks for permission.
        const next = ok && ['auto', 'default', 'acceptEdits'].includes(mode) ? mode : undefined
        if (ok && name === 'ExitPlanMode') chat.mode = next ?? 'default'
        else if (next === 'auto') chat.mode = 'auto'
        const switched =
          next && next === chat.mode && (name !== 'ExitPlanMode' || next !== 'default')
            ? [{ type: 'setMode', mode: next, destination: 'session' }]
            : []
        // A refusal without a word on what to do instead ends the turn.
        const stop = action === 'deny' && !message?.trim() && name !== 'AskUserQuestion'
        if (!ok && action !== 'cancel') {
          const tool = chat.events.find((e) => e.kind === 'tool' && e.id === toolId)
          if (tool) tool.refused = true
        }
        this.approvals.delete(id)
        signal.removeEventListener('abort', cancel)
        if (!chat.events.some((e) => e.kind === 'request' && !e.reply))
          // A background task can ask too, after the turn.
          chat.status = this.active.has(chat.id) ? 'busy' : 'done'
        this.notify(chat)
        resolve(
          ok
            ? {
                behavior: 'allow',
                updatedInput: question ? { ...input, answers } : input,
                ...(forever || switched.length
                  ? { updatedPermissions: [...(forever ? suggestions : []), ...switched] }
                  : {}),
              }
            : { ...deny(event.reply), ...(stop ? { stop } : {}) },
        )
      }
      this.approvals.set(id, { chat, complete })
      if (signal.aborted) return cancel()
      signal.addEventListener('abort', cancel, { once: true })
      chat.status = 'waiting'
      this.notify(chat)
    })
  }
  async run(chat, prompt, config, job = {}) {
    // A new turn does not wait for the last one's suggestion. Without one it starts at once, so a
    // stop right after the send still finds it.
    const selected = job.selected ?? (job.bot ? [job.bot] : [])
    const reports = selected.length ? '' : pending(chat.events)
    const given = prompt.startsWith('/')
      ? { background: reports, images: job.images }
      : { task: withReports(prompt, reports), images: job.images }
    const tail = this.tails.get(chat.id)
    // With tasks in the background their stream takes the turn, as ending it would end them.
    if (!selected.length && tail?.next) return tail.next(prompt, given)
    if (tail) await tail.cut()
    if (this.active.has(chat.id)) throw Error(t('对话正在运行'))
    if (!selected.length) return this.single(chat, prompt, config, given)
    const parallel = job.parallel && selected.length > 1
    const controller = new AbortController()
    const team = new Map()
    this.teams.set(chat.id, team)
    this.active.set(chat.id, controller)
    // i18n: zh, the default title in either language
    if (!chat.events.length && either(chat.title, '新对话')) chat.title = opening(prompt) || t('图片')
    const history = chat.events.slice()
    const carry = pending(history)
    // Pin parallel branches to the pre-send SDK message, never to a moving head.
    const anchor = history.findLast((e) => e.kind === 'user' && e.tail)?.tail
    const branch =
      chat.branch ?? (chat.session && anchor ? { session: chat.session, at: anchor } : undefined)
    const runs = selected.map(({ name, avatar, id, model }) => ({
      name,
      avatar,
      id,
      model,
      state: 'queued',
    }))
    const turn = {
      kind: 'user',
      text: prompt,
      time: Date.now(),
      runs,
      parallel: !!parallel,
      images: stored(job.images),
    }
    const chunks = selected.map(() => [])
    const detached = selected.map(
      (b, i) => (parallel && i > 0) || (b.provider && b.provider !== chat.provider),
    )
    const update = (partial = false) => {
      chat.events = history.concat(turn, ...chunks)
      chat.status = runs.some((r) => r.state === 'waiting') ? 'waiting' : 'busy'
      this.notify(chat, partial)
    }
    chat.updated = Date.now()
    update()
    const execute = async (i) => {
      const bot = selected[i],
        run = runs[i]
      const separate = detached[i]
      const child = {
        ...chat,
        events: [],
        provider: bot.provider || chat.provider,
        session: separate ? undefined : chat.session,
        branch: separate ? undefined : chat.branch,
        at: separate ? undefined : chat.at,
      }
      if (separate && parallel && child.provider === chat.provider && branch) child.branch = branch
      if (child.provider !== chat.provider) {
        child.model = ''
        child.actualModel = undefined
      }
      const worker = new Runner(
        (c, partial) => {
          const [first, ...rest] = c.events
          run.state = c.status
          run.model = first.bot?.model || run.model
          chunks[i] = rest.map((e) => ({
            ...e,
            author: { name: bot.name, id: bot.id, avatar: bot.avatar },
          }))
          if (!separate) {
            if (c.session) {
              chat.session = c.session
              delete chat.branch
              delete chat.at
            }
            turn.checkpoint ??= first.checkpoint
            if (first.tail) turn.tail = first.tail
            if (c.context) chat.context = c.context
            if (first.todos) turn.todos = first.todos
            if (c.actualModel) chat.actualModel = c.actualModel
          }
          update(partial)
        },
        this.invoke,
        this.info,
      )
      worker.instructions = this.instructions
      team.set(worker, child)
      const stop = () => worker.stop(child.id)
      controller.signal.addEventListener('abort', stop, { once: true })
      try {
        const context =
          separate && !child.branch
            ? transcript(parallel ? history : history.concat(...chunks))
            : turn.tail
              ? ''
              : carry
        // i18n: zh, for Claude
        const instructions =
          selected.length > 1
            ? '仅本次调用由 @' +
              bot.name +
              ' 负责。本轮' +
              (parallel ? '并行' : '依次') +
              '处理，仅完成你负责的部分。原始分工如下。\n' +
              prompt
            : (job.task ?? prompt)
        const reports =
          !parallel && i > 0
            ? chunks
                .slice(0, i)
                .flatMap((items, j) => (detached[j] && !separate ? [transcript(items)] : []))
                .join('\n')
            : ''
        const task = withReports(instructions, [context, reports].filter(Boolean).join('\n'))
        await worker.single(child, prompt, bot.providerConfig ?? config, {
          bot,
          task,
          separate,
          images: job.images,
        })
      } finally {
        controller.signal.removeEventListener('abort', stop)
        team.delete(worker)
      }
    }
    try {
      if (parallel) await Promise.all(selected.map((_, i) => execute(i)))
      else
        for (let i = 0; i < selected.length; i++) {
          if (controller.signal.aborted) break
          await execute(i)
          if (runs[i].state !== 'done') break
        }
      await entitle(chat, this.info)
    } finally {
      for (const run of runs) if (run.state === 'queued') run.state = 'skipped'
      const outside = chunks.flatMap((items, i) => (detached[i] ? items : []))
      if (outside.length) turn.deferred = transcript([turn, ...outside])
      chat.status = controller.signal.aborted
        ? 'idle'
        : runs.some((r) => r.state === 'error')
          ? 'error'
          : 'done'
      chat.updated = Date.now()
      this.active.delete(chat.id)
      this.teams.delete(chat.id)
      this.notify(chat)
    }
  }
  async single(
    chat,
    prompt,
    config,
    { bot, task = prompt, separate = false, background = '', images = [] } = {},
  ) {
    if (this.active.has(chat.id)) throw Error(t('对话正在运行'))
    const controller = new AbortController()
    const { signal } = controller
    this.active.set(chat.id, controller)
    // i18n: zh, the default title in either language
    if (!chat.events.length && either(chat.title, '新对话')) chat.title = opening(prompt) || t('图片')
    const asks = (text, pictures) => ({
      kind: 'user',
      text,
      time: Date.now(),
      bot: bot ? { name: bot.name, id: bot.id, model: bot.model } : undefined,
      images: stored(pictures),
    })
    let turn = asks(prompt, images)
    // The prompt is a stream that stays open until the result: approvals need the channel, and
    // messages sent meanwhile travel on it.
    const said = (text, pictures, uuid) => ({
      type: 'user',
      uuid,
      session_id: '',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [
          ...pictures.map((i) => ({
            type: 'image',
            source: { type: 'base64', media_type: i.type, data: i.data },
          })),
          ...(text ? [{ type: 'text', text }] : []),
        ],
      },
    })
    const waiting = []
    // Sent while running, and not yet seen by Claude.
    const steers = []
    const sent = new WeakMap() // the id each was sent under, to take it back
    let closed = false
    let wake = Promise.withResolvers()
    const answered = {
      resolve() {
        closed = true
        wake.resolve()
      },
    }
    const input = (async function* () {
      yield said(task, images)
      while (true) {
        while (waiting.length) yield waiting.shift()
        if (closed) return
        await wake.promise
        wake = Promise.withResolvers()
      }
    })()
    const inlet = !bot &&
      !separate && {
        push: (event, pictures) => {
          resume()
          steers.push(event)
          sent.set(event, randomUUID())
          waiting.push(said(event.text, pictures, sent.get(event)))
          wake.resolve()
        },
      }
    if (inlet) this.inputs.set(chat.id, inlet)
    chat.events.push(turn)
    chat.updated = Date.now()
    chat.status = 'busy'
    this.notify(chat)
    let musing
    // Set when the user refused a tool call outright, which stops the turn without a notice.
    let refused = false
    const creating = new Map()
    // Claude's own calls, not its subagents', that have no result yet.
    const open = new Set()
    const settle = (msg) => {
      if (msg.uuid && !open.size)
        this.steps.set(chat.id, { at: msg.uuid, events: chat.events.filter((e) => !steers.includes(e)) })
    }
    if (chat.tasks?.every((t) => t.status === 'completed')) delete chat.tasks
    let partial,
      finished = false
    // After the result the stream stays open a few seconds for a suggested next prompt, which
    // the CLI only sends while its input is open. The turn already reads as done meanwhile.
    const tailing = !bot && !separate
    const over = Promise.withResolvers()
    delete chat.suggestion
    // The CLI takes its background tasks with it when its input closes, so the stream of a turn that
    // leaves some running is held open past the turn's end. Claude, told that they ended, goes on with
    // it; and the turns sent meanwhile run on it too. chat.background is what runs, for the interface.
    const shellCommands = new Map()
    let parked = false // the turn is over, the stream open
    let held = false // and that for background tasks, or for what Claude says on their end
    let idling = false // a Bot's turn, which others wait for, is not over before its tasks are
    let interrupted = false
    let forcing
    let asked // the id of a prompt sent on a held stream
    let ended = Promise.withResolvers()
    let feed
    let closing
    const closeIn = (time) => {
      clearTimeout(closing)
      closing = setTimeout(() => answered.resolve(), time).unref()
    }
    // Claude is at work again, on the end of a task or on a message sent meanwhile. A task can also
    // end just as the turn does, so this takes back a turn that already read as done.
    const resume = () => {
      if (!parked && !idling) return
      begin()
      turn.woke = Date.now()
      delete turn.halted
    }
    const begin = () => {
      clearTimeout(closing)
      parked = held = idling = finished = interrupted = refused = false
      this.tails.delete(chat.id)
      this.active.set(chat.id, controller)
      if (inlet && !closed) this.inputs.set(chat.id, inlet)
      chat.status = 'busy'
    }
    // The turn is over, and the stream stays open.
    const park = (status) => {
      clearTimeout(forcing)
      parked = true
      held = !!chat.background?.length
      interrupted = refused = false
      if (status !== 'done') {
        turn.halted = true
        for (const e of chat.events.slice(chat.events.indexOf(turn)))
          if (e.kind === 'tool' && !e.state) Object.assign(e, { state: 'stopped', ended: Date.now() })
      }
      open.clear()
      musing = partial = undefined
      chat.status = status
      chat.updated = Date.now()
      this.active.delete(chat.id)
      this.inputs.delete(chat.id)
      this.steps.delete(chat.id)
      this.tails.set(chat.id, tail)
      if (!held) closeIn(8000)
      ended.resolve()
    }
    // What the stream was last told; the mode is told anew each time, as Claude Code changes it too.
    const set = { model: chat.model, effort: chat.effort, bypass: chat.mode === 'bypassPermissions' }
    const adapt = async () => {
      const { model, effort, mode } = chat
      if (model !== set.model) await feed.setModel?.(model || config?.model)
      set.model = model
      if (effort !== set.effort) await feed.applyFlagSettings?.({ effortLevel: effort || null })
      set.effort = effort
      await feed.setPermissionMode?.(mode)
    }
    const next = async (text, { task = text, images = [] } = {}) => {
      begin()
      ended = Promise.withResolvers()
      const { promise } = ended
      const id = (asked = randomUUID())
      if (chat.tasks?.every((t) => t.status === 'completed')) delete chat.tasks
      delete chat.suggestion
      turn = asks(text, images)
      chat.events.push(turn)
      chat.updated = Date.now()
      this.notify(chat)
      try {
        await adapt()
        // It may have been stopped meanwhile.
        if (!parked && asked === id) {
          waiting.push(said(task, images, id))
          wake.resolve()
        }
      } catch (e) {
        chat.events.push({ kind: 'notice', text: redact(e.message) })
        park('error')
        this.notify(chat)
      }
      return promise
    }
    const tail = {
      cut: () => (controller.abort(), over.promise),
      adapt,
      get held() {
        return held
      },
      // Skipping permissions has to be allowed from the start.
      get next() {
        return held && !closed && (set.bypass || chat.mode !== 'bypassPermissions') ? next : undefined
      },
    }
    // Stops the turn alone. Messages Claude has not seen are taken back into the queue.
    const brake = () => {
      if (!tailing || !chat.background?.length || !feed?.interrupt) return false
      if (interrupted) return true
      interrupted = true
      const back = (id) => feed.cancelAsyncMessage?.(id).catch(() => false) ?? false
      const task = async () => {
        const kept = []
        for (const e of steers.slice()) if (await back(sent.get(e))) kept.push(e)
        for (const e of kept) steers.splice(steers.indexOf(e), 1)
        chat.events = chat.events.filter((e) => !kept.includes(e))
        if (kept.length) requeue(kept)
        const unseen = asked && !turn.checkpoint
        const waits = waiting.findIndex((m) => m.uuid === asked)
        if (waits >= 0) waiting.splice(waits, 1)
        if (unseen && (waits >= 0 || (await back(asked)))) {
          if (parked) return
          turn.checkpoint = 'unsent:' + randomUUID()
          asked = undefined
          park('idle')
          return this.notify(chat)
        }
        this.dismiss(chat.id)
        await feed.interrupt()
      }
      forcing = setTimeout(() => controller.abort(), 6000).unref()
      task().catch(() => controller.abort())
      return true
    }
    const requeue = (list) => {
      chat.queue = [
        ...list.map((e) => ({ id: randomUUID(), text: e.text, images: e.images, now: e.now })),
        ...(chat.queue ?? []),
      ]
    }
    // i18n: zh, the mark that stands for a key in the record
    const redact = (s) => (config?.key ? String(s).replaceAll(config.key, '[密钥]') : String(s))
    try {
      const key = bot ? 'ember-' + bot.id : undefined
      const inKiln = bot ? undefined : this.tools(chat)
      const instructions = await this.instructions(chat)
      const options = {
        ...connection(bot?.model ? { ...chat, model: bot.model } : chat, config),
        ...(bot
          ? {
              agent: key,
              skills: [],
              strictMcpConfig: true,
              mcpServers: bot.mcpServers ?? {},
              ...(bot.tools ? { tools: bot.tools } : {}),
              agents: {
                [key]: {
                  description: 'Kiln Bot @' + bot.name,
                  // i18n: zh, for Claude
                  prompt: '你是 @' + bot.name + '。\n' + bot.prompt,
                  model: bot.model || 'inherit',
                },
              },
            }
          : inKiln
            ? { mcpServers: { kiln: inKiln }, allowedTools: harmless }
            : {}),
        cwd: chat.root,
        resume: chat.session || chat.branch?.session,
        resumeSessionAt: chat.branch?.at ?? chat.at,
        forkSession: chat.branch ? true : undefined,
        enableFileCheckpointing: !separate,
        promptSuggestions: tailing || undefined,
        ...(separate ? { persistSession: false } : {}),
        extraArgs: { 'replay-user-messages': null, ...inChrome(chat, !bot && this.chrome()) },
        abortController: controller,
        permissionMode: chat.mode === 'plan' ? 'plan' : bot?.mode || chat.mode,
        allowDangerouslySkipPermissions:
          chat.mode === 'bypassPermissions' && !bot?.mode ? true : undefined,
        effort: bot?.effort || chat.effort || undefined,
        includePartialMessages: true,
        systemPrompt: {
          type: 'preset',
          preset: 'claude_code',
          // Re-render on resume so a mention changes the role for just this turn.
          snapshot: false,
          // Claude Code's own prompt, with no instructions of Kiln's: Claude is to behave as it does
          // elsewhere. Only the user's own are added, and replies this session has not seen, when a
          // slash command leaves no room for them in the message.
          append:
            [instructions, background && record(background)].filter(Boolean).join('\n\n') || undefined,
        },
        canUseTool: async (name, input, opts) => {
          // Claude works in Kiln's terminals without asking the user, in every mode that lets it work.
          if (inKiln && own(name))
            return chat.mode === 'plan'
              ? deny('Nothing is run while planning.')
              : { behavior: 'allow', updatedInput: input }
          const { stop, ...answer } = await this.ask(
            chat,
            name,
            input,
            AbortSignal.any([signal, opts.signal]),
            opts.toolUseID,
            opts.suggestions,
          )
          if (!stop) return answer
          // The CLI ends the turn itself; the abort is only for one that carries on regardless.
          refused = true
          forcing = setTimeout(() => controller.abort(), 4000).unref()
          return { ...answer, interrupt: true }
        },
      }
      feed = this.invoke({ prompt: input, options })
      this.feeds.set(chat.id, feed)
      this.brakes.set(chat.id, brake)
      for await (const msg of feed) {
        if (signal.aborted) break
        if (msg.type === 'system' && msg.subtype === 'init') {
          resume()
          chat.session = msg.session_id
          delete chat.branch
          delete chat.at
          if (turn.bot) turn.bot.model = msg.model
          if (!bot?.model) chat.actualModel = msg.model
          chat.terminalCommands = msg.terminal_slash_commands || []
          chat.commands = commandRows(
            feed,
            (await feed.supportedCommands?.().catch(() => [])) ?? [],
            msg.slash_commands,
            chat.terminalCommands,
            msg.skills,
          )
          if (feed.supportedModels) {
            if (chat.provider === 'local')
              chat.models = await feed.supportedModels().catch(() => chat.models)
          }
        } else if (msg.type === 'system' && msg.subtype === 'commands_changed') {
          const skills = chat.commands?.filter((c) => c.skill).map((c) => c.name)
          chat.commands = commandRows(feed, msg.commands, [], chat.terminalCommands, skills)
        } else if (msg.type === 'system' && msg.subtype === 'local_command_output') {
          if (msg.content)
            chat.events.push({ kind: 'assistant', text: redact(msg.content), time: Date.now() })
        } else if (msg.type === 'system' && msg.subtype === 'background_tasks_changed') {
          const before = new Map(chat.background?.map((task) => [task.id, task]))
          chat.background = msg.tasks
            .filter((task) => !task.ambient)
            .map((task) => ({
              ...(before.get(task.task_id) ?? {
                id: task.task_id,
                time: Date.now(),
                agent: task.task_type === 'local_agent' || undefined,
              }),
              text: redact(task.description),
            }))
          if (chat.background.length) {
            clearTimeout(closing)
            held = parked
          }
          // Claude is told next and goes on. Should it not be, the stream ends here.
          else if (held || idling) closeIn(10000)
        } else if (msg.type === 'system' && msg.subtype === 'task_started') {
          const task = chat.background?.find((task) => task.id === msg.task_id)
          const command = shellCommands.get(msg.tool_use_id)
          if (!task || !command) continue
          task.command = command
        } else if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
          chat.events.push({
            kind: 'notice',
            tone: 'info',
            text: t('上下文已压缩，之前的对话仍可在上方查看。'),
          })
          chat.context = undefined
        } else if (msg.type === 'stream_event') {
          const e = msg.event
          if (e.type !== 'content_block_delta') continue
          if (e.delta.type === 'thinking_delta' && e.delta.thinking) {
            if (!musing) chat.events.push((musing = { kind: 'thinking', text: '' }))
            musing.text += e.delta.thinking
            this.notify(chat, true)
          }
          if (e.delta.type !== 'text_delta') continue
          if (!partial) {
            partial = { kind: 'assistant', text: '', time: Date.now() }
            chat.events.push(partial)
          }
          partial.text += e.delta.text
          this.notify(chat, true)
          continue
        } else if (msg.type === 'assistant') {
          if (msg.uuid && !msg.parent_tool_use_id) turn.tail = msg.uuid
          if (msg.context_usage) chat.context = msg.context_usage
          else if (!msg.parent_tool_use_id && msg.message.usage?.input_tokens) {
            const u = msg.message.usage
            chat.context = {
              total_tokens:
                u.input_tokens +
                (u.cache_read_input_tokens || 0) +
                (u.cache_creation_input_tokens || 0) +
                (u.output_tokens || 0),
              model: msg.message.model,
            }
          }
          for (const block of msg.message.content) {
            if (block.type === 'text') {
              if (partial) Object.assign(partial, { text: redact(block.text), time: Date.now() })
              else chat.events.push({ kind: 'assistant', text: redact(block.text), time: Date.now() })
              partial = undefined
            } else if (block.type === 'thinking') {
              // Some models return only a signature; an empty row would say nothing.
              const text = redact(block.thinking || '')
              if (musing) musing.text = text || musing.text
              else if (text) chat.events.push({ kind: 'thinking', text })
              musing = undefined
            } else if (
              block.type === 'tool_use' &&
              !['AskUserQuestion', 'ExitPlanMode'].includes(block.name) &&
              !plan(chat, turn, block, creating)
            ) {
              const file = block.input.file_path
              if (typeof block.input.command === 'string')
                shellCommands.set(block.id, redact(block.input.command).slice(0, 16000))
              chat.events.push({
                kind: 'tool',
                id: block.id,
                name: block.name,
                file: file ? path.relative(chat.root, file).split(path.sep).join('/') : undefined,
                text: redact(JSON.stringify(block.input, null, 2)).slice(0, 16000),
                time: Date.now(),
                ...delta(block.name, block.input),
              })
            }
          }
          if (!msg.parent_tool_use_id) {
            for (const block of msg.message.content) if (block.type === 'tool_use') open.add(block.id)
            if (msg.message.content.some((b) => b.type === 'text')) settle(msg)
          }
        } else if (
          msg.type === 'user' &&
          msg.isReplay &&
          msg.uuid &&
          !msg.parent_tool_use_id &&
          !msg.isSynthetic &&
          (typeof msg.message.content === 'string' ||
            !msg.message.content.some((block) => block.type === 'tool_result'))
        ) {
          // The first echo is the prompt itself; later ones are messages sent while it ran,
          // which take their place in the conversation at the point where Claude saw them.
          if (!turn.checkpoint) turn.checkpoint = msg.uuid
          else if (steers.length) {
            const seen = steers.shift()
            seen.steer = 'seen'
            chat.events.splice(chat.events.indexOf(seen), 1)
            chat.events.push(seen)
            partial = undefined
          }
        } else if (msg.type === 'user' && Array.isArray(msg.message.content)) {
          if (
            msg.uuid &&
            !msg.parent_tool_use_id &&
            msg.message.content.some((b) => b.type === 'tool_result')
          )
            turn.tail = msg.uuid
          for (const block of msg.message.content) {
            const tool = chat.events.find((e) => e.kind === 'tool' && e.id === block.tool_use_id)
            const made = creating.get(block.tool_use_id)
            if (made) {
              // The list numbers its own tasks; later updates name them by that number.
              const number = JSON.stringify(block.content ?? '').match(/(?:#|id\W{1,5})(\d+)/)?.[1]
              if (number) made.id = number
              turn.todos = chat.tasks?.map((t) => ({ ...t }))
            }
            if (tool) {
              tool.state = block.is_error ? 'error' : 'done'
              tool.ended = Date.now()
              if (
                !block.is_error &&
                this.versions &&
                ['Write', 'Edit', 'MultiEdit'].includes(tool.name)
              ) {
                const kept = keep(
                  path.join(this.versions, chat.id),
                  chat.root,
                  tool.id,
                  msg.tool_use_result,
                )
                if (kept) tool.kept = kept
              }
              tool.output = redact(
                typeof block.content === 'string' ? block.content : JSON.stringify(block.content),
              ).slice(0, 12000)
            }
          }
          if (!msg.parent_tool_use_id && msg.message.content.some((b) => open.delete(b.tool_use_id)))
            settle(msg)
        } else if (msg.type === 'rate_limit_event') {
          const info = msg.rate_limit_info
          if (info?.status && info.status !== 'allowed')
            chat.limit = {
              status: info.status,
              resets: info.resetsAt,
              used: info.utilization,
              type: info.rateLimitType,
            }
          else delete chat.limit
        } else if (msg.type === 'result') {
          // A message that arrived too late for this turn gets a turn of its own on the same stream.
          const failed = msg.is_error || msg.subtype !== 'success'
          // So does a prompt sent just as Claude went on by itself, or while it was told of a task's end:
          // that was the end of what it said to that.
          const aside = msg.origin?.kind === 'task-notification'
          const later = !turn.checkpoint && (aside || (asked && !turn.text.startsWith('/')))
          if (!failed && (steers.length || later)) {
            this.notify(chat)
            continue
          }
          if (chat.context && !chat.context.raw_max_tokens) {
            const max = msg.modelUsage?.[chat.context.model]?.contextWindow
            if (max) chat.context.raw_max_tokens = max
          }
          const tasks = !!chat.background?.length
          const halt = refused || (interrupted && failed)
          if (failed) {
            const text = msg.result || msg.errors?.join('\n') || msg.subtype
            if (!tasks || !tailing) throw Error(text)
            if (!halt) chat.events.push({ kind: 'notice', text: redact(text) })
          } else if (chat.events.at(-1)?.kind === 'user' && msg.result)
            chat.events.push({ kind: 'assistant', text: redact(msg.result), time: Date.now() })
          finished = true
          if (tailing && (tasks || !refused)) park(halt ? 'idle' : failed ? 'error' : 'done')
          else if (tasks && !refused) idling = true
          else answered.resolve()
        } else if (msg.type === 'prompt_suggestion') {
          // One that comes while the turn goes on is a guess from before its end.
          if (!this.tails.has(chat.id)) continue
          const text = String(msg.suggestion ?? '').trim()
          if (text) chat.suggestion = redact(text).slice(0, 300)
          if (!held) answered.resolve()
        } else continue
        await entitle(chat, this.info)
        this.notify(chat)
      }
      await entitle(chat, this.info)
      if (parked) return
      if (!finished) throw Error(t('连接意外中断'))
      chat.status = 'done'
    } catch (e) {
      // The end of the stream does not undo a finished turn.
      if (parked) return
      if (finished && !refused) chat.status = 'done'
      else {
        const stopped = refused || interrupted || signal.aborted
        chat.status = stopped ? 'idle' : 'error'
        // Stopping is its own answer: the turn just ends where it was, without a notice.
        if (!stopped) chat.events.push({ kind: 'notice', text: redact(e.message) })
      }
    } finally {
      const status = chat.status
      // A turn that did not run to its end keeps its plan in view, where it stopped.
      if (!parked && (refused || status !== 'done')) turn.halted = true
      // Calls still open when the run ends will not finish now.
      for (const e of chat.events.slice(chat.events.indexOf(turn)))
        if (e.kind === 'tool' && !e.state) Object.assign(e, { state: 'stopped', ended: Date.now() })
      // Stopped before Claude saw the prompt: it has no SDK id, and nothing after it to restore.
      // A local mark still lets it be edited, forked or cut like any other turn.
      if (signal.aborted && !finished && !turn.checkpoint && chat.events.includes(turn))
        turn.checkpoint = 'unsent:' + randomUUID()
      answered.resolve()
      clearTimeout(closing)
      clearTimeout(forcing)
      delete chat.background
      for (const item of this.approvals.values())
        if (item.chat === chat) item.complete({ action: 'cancel' })
      chat.status = status
      // What Claude never got to see waits in the queue, first in line.
      if (steers.length) {
        chat.events = chat.events.filter((e) => !steers.includes(e))
        requeue(steers)
      }
      this.inputs.delete(chat.id)
      this.steps.delete(chat.id)
      expire(chat)
      this.active.delete(chat.id)
      this.tails.delete(chat.id)
      this.feeds.delete(chat.id)
      this.brakes.delete(chat.id)
      if (!parked) chat.updated = Date.now()
      this.notify(chat)
      ended.resolve()
      over.resolve()
    }
  }
}
