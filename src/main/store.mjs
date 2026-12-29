import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { validateBot } from '../shared/bots.mjs'
import { either, setLanguage, t } from '../shared/i18n.mjs'

// What a new conversation starts with. A custom API names its own models, so there the model and
// effort stay unset and its configured model applies.
export const defaults = (provider) => ({
  provider,
  mode: 'auto',
  ...(provider === 'local' ? { model: 'claude-opus-5-6', effort: 'high' } : { model: '', effort: '' }),
})
// A conversation nobody has used or set up yet: nothing sent, not renamed or pinned, and
// no rewind of its own.
export const blank = (chat) =>
  !chat.events.length &&
  !chat.queue?.length &&
  // i18n: zh, the stored default title
  either(chat.title, '新对话') &&
  !['session', 'branch', 'undo', 'pinned'].some((k) => chat[k])

// The project a conversation belongs to: its folder, or '' for one outside any project.
export const place = (chat) => (chat.loose ? '' : chat.root)

export class Store {
  constructor(location) {
    this.db = new DatabaseSync(location)
    this.db.exec('CREATE TABLE IF NOT EXISTS data (id TEXT PRIMARY KEY, val TEXT NOT NULL)')
    // The interface language last chosen, so texts written before the window opens follow it too.
    const language = this.get('language')
    if (language) setLanguage(language)
    this.projects = this.get('projects') ?? []
    // Where a conversation outside any project (`loose`) points until its first message gives it a
    // folder of its own. Set by main.mjs.
    this.lobby = ''
    this.bots = this.get('bots') ?? []
    this.chats = this.db
      .prepare("SELECT val FROM data WHERE id LIKE 'chat:%'")
      .all()
      .map((x) => JSON.parse(x.val))
    for (const chat of this.chats) {
      // Conversations no longer archive; ones archived before show in the list again.
      if (chat.botId || 'archived' in chat) {
        delete chat.botId
        delete chat.archived
        this.save(chat)
      }
      // Background tasks end with Kiln. resting was written until 0.4.0.
      delete chat.background
      delete chat.resting
      if (['busy', 'waiting'].includes(chat.status)) {
        chat.status = 'idle'
        expire(chat)
        chat.events.push({ kind: 'notice', tone: 'warn', text: t('上次运行中断，可发送消息继续。') })
        this.save(chat)
      }
    }
  }
  get(id) {
    const row = this.db.prepare('SELECT val FROM data WHERE id=?').get(id)
    if (row) return JSON.parse(row.val)
  }
  set(id, val) {
    this.db.prepare('INSERT OR REPLACE INTO data VALUES (?,?)').run(id, JSON.stringify(val))
  }
  save(chat) {
    this.set('chat:' + chat.id, chat)
  }
  project(root) {
    if (!this.projects.includes(root)) {
      this.projects.unshift(root)
      this.set('projects', this.projects)
    }
  }
  // The projects in the order given; any it leaves out keep theirs, after it.
  arrange(roots) {
    const known = new Set([...this.projects, ...this.chats.map(place).filter(Boolean)])
    const first = roots.filter((root) => known.has(root))
    this.projects = [...new Set([...first, ...this.projects])]
    this.set('projects', this.projects)
    return this.projects
  }
  bot(id) {
    const bot = this.bots.find((b) => b.id === id)
    if (!bot) throw Error(t('Bot 已不存在'))
    return bot
  }
  saveBot(input) {
    const bot = { id: input.id ? this.bot(input.id).id : randomUUID(), ...validateBot(input, this.bots) }
    const next = input.id ? this.bots.map((b) => (b.id === bot.id ? bot : b)) : [...this.bots, bot]
    this.set('bots', next)
    this.bots = next
    return next
  }
  deleteBot(id) {
    this.bot(id)
    const next = this.bots.filter((b) => b.id !== id)
    this.set('bots', next)
    this.bots = next
    return next
  }
  // An empty root starts a conversation outside any project.
  create(root, provider = 'local') {
    if (root && !this.projects.includes(root)) throw Error(t('请先添加项目'))
    const chat = {
      id: randomUUID(),
      root: root || this.lobby,
      ...(root ? {} : { loose: true }),
      ...defaults(provider),
      title: t('新对话'),
      status: 'idle',
      updated: Date.now(),
      events: [],
    }
    this.chats.push(chat)
    this.save(chat)
    return chat
  }
  // The blank conversations of a project, or with an empty root those outside any project.
  blanks(root) {
    return this.chats.filter((c) => place(c) === root && blank(c)).sort((a, b) => b.updated - a.updated)
  }
  // For 新建: goes back to the project's blank conversation, reset to the defaults, instead of adding
  // another one beside it.
  open(root, provider = 'local') {
    const chat = this.blanks(root)[0]
    if (!chat) return this.create(root, provider)
    if (chat.provider !== provider)
      for (const key of ['commands', 'models', 'endpoint']) delete chat[key]
    delete chat.actualModel
    Object.assign(chat, defaults(provider), { updated: Date.now() })
    this.save(chat)
    return chat
  }
  // A copy of the conversation up to events[index], or up to a step of the turn still running (see
  // Runner.steps), where that turn then ends as if it had been stopped.
  branch(chat, index, step) {
    const kept = step ? [...step.events] : chat.events.slice(0, index)
    let previous = kept.findLast((e) => e.kind === 'user' && !e.steer)
    if (step) {
      const turn = previous
      previous = { ...turn, tail: step.at, halted: true }
      kept.splice(kept.indexOf(turn), 1, previous)
    }
    if (index && !previous?.tail) throw Error(t('上一轮缺少 SDK 消息 ID，无法定位分支起点'))
    const next = this.create(place(chat), chat.provider)
    Object.assign(next, {
      root: chat.root,
      title: t('{title}（分叉）', { title: chat.title }),
      model: chat.model,
      effort: chat.effort,
      mode: chat.mode,
      endpoint: chat.endpoint,
      branch: previous
        ? { session: chat.session ?? chat.branch?.session, at: previous.tail }
        : undefined,
      events: kept.map(({ checkpoint, ...e }) =>
        e.kind === 'tool' && !e.state ? { ...e, state: 'stopped', ended: Date.now() } : e,
      ),
    })
    if (step) expire(next)
    this.save(next)
    return next
  }
  remove(id) {
    const chat = this.find(id)
    this.db.prepare('DELETE FROM data WHERE id=?').run('chat:' + id)
    this.chats.splice(this.chats.indexOf(chat), 1)
    return chat
  }
  find(id) {
    const chat = this.chats.find((c) => c.id === id)
    if (!chat) throw Error(t('找不到对话'))
    return chat
  }
}
// Cut a chat back to just before events[index]. The next send resumes the same SDK
// session at the last kept turn, or starts a fresh session when no kept turn has an SDK id.
export function truncate(chat, index) {
  chat.events = chat.events.slice(0, index)
  delete chat.suggestion
  const at = chat.events.findLast((e) => e.kind === 'user' && e.tail)?.tail
  if (at) chat.at = at
  else for (const key of ['session', 'at', 'branch', 'context']) delete chat[key]
}
// Points a conversation at another folder. Claude Code finds a session by its id from any folder, so
// Claude still remembers everything; what is tied to the old folder is dealt with here.
export function rebase(chat, root) {
  for (const e of chat.events) {
    // Paths are kept relative to the folder, so the same files need new ones.
    if (e.file) e.file = path.relative(root, path.resolve(chat.root, e.file)).split(path.sep).join('/')
    // Checkpoints name files relative to the folder too: from the new one, restoring an earlier turn
    // would reach for files of the same name there. See rewindFiles in agent.mjs.
    if (e.kind === 'user' || e.kind === 'tool') e.away = true
  }
  chat.root = root
  for (const key of ['commands', 'terminalCommands', 'redo']) delete chat[key]
}
export function expire(chat) {
  for (const e of chat.events) {
    for (const run of e.runs ?? [])
      if (['busy', 'waiting', 'queued'].includes(run.state)) run.state = 'idle'
    // i18n: zh, the fixed reply mark (see Runner.ask in agent.mjs)
    if (e.kind === 'request' && !e.reply) e.reply = '已取消'
    if (e.kind === 'tool' && !e.state) e.state = 'ended'
  }
}
