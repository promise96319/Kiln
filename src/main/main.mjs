import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  net,
  Notification,
  protocol,
  safeStorage,
  shell,
} from 'electron'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  mkdirSync,
  existsSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { Store, blank, place, rebase, truncate } from './store.mjs'
import { snapshot, seal, edited, putBack } from './undo.mjs'
import { resources, prepareBot, parseServers, selectedServers } from './bot-resources.mjs'
import { Schedules } from './schedules.mjs'
import { kilnTools } from './tools.mjs'
import { Instructions } from './instructions.mjs'
import { routeBot } from '../shared/bots.mjs'
import { setLanguage, t } from '../shared/i18n.mjs'
import { looks, grounds } from '../shared/look.mjs'
// An error that other code recognises by its code rather than by its text, which is translated.
const coded = (code, message) => Object.assign(Error(message), { code })
import {
  chromeByDefault,
  Runner,
  testServers,
  cli,
  endpoint,
  catalog,
  contextUsage,
  planUsage,
  gatewayModels,
  efforts,
  checkpoint,
  rewindFiles,
  forget,
  home,
  recover,
  entitle,
  toolInputs,
} from './agent.mjs'
import {
  changes,
  branch,
  read,
  tree,
  search,
  mentions,
  grep,
  resolveFile,
  versions,
  fragments,
  scratch,
} from './files.mjs'
import { Pages, isPage, scheme } from './pages.mjs'
import { Terminals, hyper } from './terminals.mjs'

const usageCache = { value: undefined, pending: undefined }
app.setName('Kiln')
// The tests run Kiln unseen, so that it neither takes the keyboard from whoever is at the computer nor
// gets their mouse: the window is drawn as ever but invisible, and no notification comes up.
const unseen = !!process.env.KILN_TEST_UNSEEN
if (unseen) {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory')
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
  Notification.prototype.show = () => {}
}
// Kiln was called Ember: its data stays where Ember kept it, so conversations, settings and Bots carry
// over, and one lock still keeps a single copy running. A --user-data-dir given at launch (the tests)
// still wins.
if (!app.commandLine.hasSwitch('user-data-dir'))
  app.setPath('userData', path.join(app.getPath('appData'), 'Ember'))
if (!app.requestSingleInstanceLock()) app.quit()
// Has to be said before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, stream: true } },
])
const base = path.dirname(fileURLToPath(import.meta.url))
const data = path.join(app.getPath('userData'), 'workspace')
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(data, { recursive: true })
    const store = new Store(path.join(data, 'client.db'))
    // Light or dark as chosen in Settings. The page, the menus and the dialogs all follow this, and the
    // window's own colour is kept in step, so it does not flash white before the page is drawn.
    nativeTheme.themeSource = store.get('prefs')?.look ?? 'system'
    const ground = () => grounds[nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
    store.lobby = path.join(data, 'lobby')
    mkdirSync(store.lobby, { recursive: true })
    // The folder of a conversation outside any project: Documents/Kiln/<date>/<name>.
    const newFolder = (name) => {
      const now = new Date()
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      return scratch(
        path.join(
          app.getPath('documents'),
          'Kiln',
          day.map((n) => String(n).padStart(2, '0')).join('-'),
        ),
        name,
      )
    }
    // Removes such a folder once no conversation uses it, and its day's folder, but only when empty:
    // anything Claude or the user put there stays.
    const tidy = (folder) => {
      if (folder === store.lobby || store.chats.some((c) => c.root === folder)) return
      try {
        rmdirSync(folder)
        rmdirSync(path.dirname(folder))
      } catch {}
    }
    const timers = new Map()
    let win
    nativeTheme.on('updated', () => {
      if (win && !win.isDestroyed()) win.setBackgroundColor(ground())
    })
    const terminals = new Terminals((key, event) => {
      if (win && !win.isDestroyed()) win.webContents.send('shell', key, event)
    })
    let inTerminal = false // whether a terminal has the focus
    let inFile = false // whether an open file has it
    // On macOS closing the window only puts it away: conversations and terminals go on, and it comes
    // back as it was from the Dock. Quitting is what ends them.
    const mac = process.platform === 'darwin'
    let quitting = false
    app.on('before-quit', () => (quitting = true))
    function present() {
      if (!win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      if (unseen) return win.showInactive()
      win.show()
      win.focus()
    }
    function putAway() {
      if (!win.isFullScreen()) return win.hide()
      // Hidden in full screen it would leave its empty black space behind.
      win.once('leave-full-screen', () => win.hide())
      win.setFullScreen(false)
    }
    // The menus macOS gives every app, but for File: all it has is Close Window, and its ⌘W is too
    // easily pressed by mistake. The window's own button still closes it.
    if (mac)
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
        ]),
      )
    app.on('activate', present)
    app.on('second-instance', present)
    function broadcast(chat, partial = false) {
      if (!store.chats.includes(chat)) return
      if (partial && timers.has(chat.id)) return
      if (partial) {
        timers.set(
          chat.id,
          setTimeout(() => {
            timers.delete(chat.id)
            if (!win?.isDestroyed()) win.webContents.send('changed', chat)
          }, 55),
        )
        return
      }
      clearTimeout(timers.get(chat.id))
      timers.delete(chat.id)
      store.save(chat)
      if (win && !win.isDestroyed()) win.webContents.send('changed', chat)
      announce(chat)
      void drain(chat)
    }
    // Tells the user a chat needs them or has finished, but only while they are looking elsewhere.
    const last = new Map()
    function announce(chat) {
      const was = last.get(chat.id)
      last.set(chat.id, chat.status)
      const body = { done: t('已完成'), waiting: t('等待你的回答'), error: t('执行失败') }[chat.status]
      if (!was || was === chat.status || !body || chat.queue?.length) return
      if (!win || win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return
      if (store.get('prefs')?.quiet) return
      // Of a scheduled run, such as a reminder, what it came to is the news.
      const reply =
        chat.schedule &&
        chat.status === 'done' &&
        chat.events
          .findLast((e) => e.kind === 'assistant')
          ?.text.trim()
          .split('\n')[0]
      const note = new Notification({ title: chat.title, body: reply?.slice(0, 200) || body })
      note.on('click', () => {
        if (win.isDestroyed()) return
        present()
        win.webContents.send('opened', chat.id)
      })
      note.show()
    }
    // Pictures are stored once, by id, and shared by every chat whose history shows them.
    const pictures = path.join(data, 'attachments')
    mkdirSync(pictures, { recursive: true })
    const kinds = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
    const pictureFile = ({ id, type }) => {
      if (!/^[0-9a-f-]{36}$/.test(id ?? '') || !kinds[type]) throw Error(t('图片无效'))
      return path.join(pictures, id + '.' + kinds[type])
    }
    const owned = (c) =>
      [...c.events, ...(c.queue ?? []), ...(c.undo?.events ?? [])].flatMap((e) => e.images ?? [])
    const shown = () => store.chats.flatMap(owned)
    function sweep() {
      const keep = new Set(shown().map((p) => p.id))
      for (const name of readdirSync(pictures))
        if (!keep.has(name.split('.')[0])) rmSync(path.join(pictures, name), { force: true })
    }
    sweep()
    const runner = new Runner(broadcast)
    runner.versions = path.join(data, 'versions')
    // As Claude Code itself is set, until it is chosen here.
    const chrome = () => store.get('prefs')?.chrome ?? chromeByDefault()
    runner.chrome = chrome
    // Files outside the project can be looked at once Claude has shown them, and only in that conversation.
    // They are read as the files of their own folder.
    const reach = (c, file) =>
      typeof file === 'string' && path.isAbsolute(file) && c.shown?.includes(file)
        ? [path.dirname(file), path.basename(file)]
        : [c.root, file]
    runner.tools = (c) => {
      const tell = (what) => {
        if (win && !win.isDestroyed()) win.webContents.send('shown', c.id, { root: c.root, ...what })
      }
      return kilnTools({
        async show({ path: file, line, changes: diff }) {
          if (!file) {
            if (!diff) throw Error('Say which file.')
            return tell({ list: true })
          }
          const full = await fs.realpath(path.resolve(c.root, file))
          const rel = path.relative(await fs.realpath(c.root), full)
          const inside = !path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..'
          const name = inside ? rel.split(path.sep).join('/') : full
          if (!inside && diff) throw Error('Only files of the project have changes to show.')
          // What the panel cannot show is said here, not on the user's screen. A page is shown as it runs.
          if (inside) await read(c.root, name, diff)
          else await read(path.dirname(full), path.basename(full))
          if (!inside && !c.shown?.includes(full)) {
            c.shown = [...(c.shown ?? []), full].slice(-200)
            broadcast(c)
          }
          tell({ file: { path: name, diff, line } })
        },
        // As the conversation works itself, but never without any check: nobody may be there to look on.
        schedules: {
          list: () => schedules.list(),
          save: (task) => {
            if (!task.id && c.aside)
              throw Error(
                'A scheduled run cannot set up tasks of its own. The user can, in this conversation.',
              )
            const mode = ['plan', 'bypassPermissions'].includes(c.mode) ? 'auto' : c.mode
            return schedules.save(
              task.id ? task : { root: place(c), model: c.model, effort: c.effort, mode, ...task },
            )
          },
          remove: (id) => actions.removeSchedule(id),
          run: (id) => schedules.run(id),
        },
        // A run that nobody looks on changes nothing in what Claude is told from then on.
        instructions: {
          root: place(c),
          list: () => instructions.list(),
          find: (name) => instructions.find(name),
          ...Object.fromEntries(
            ['create', 'write', 'rename', 'use', 'remove'].map((op) => [
              op,
              async (...args) => {
                if (c.aside)
                  throw Error(
                    'A scheduled run cannot change the instructions. The user can have that done in this conversation.',
                  )
                const result = await (op === 'remove'
                  ? actions.instructionRemove(...args)
                  : instructions[op](...args))
                if (win && !win.isDestroyed()) win.webContents.send('instructions')
                return result
              },
            ]),
          ),
        },
        shells: {
          run: (command, key, time) =>
            terminals.run(
              c.root,
              command,
              key,
              time,
              async (key) => {
                await actions.terminalOpen(c.id, key, 80, 24)
                // Nothing draws it yet: the page opens it again once it is on screen.
                terminals.detach(key)
              },
              (key) => tell({ terminal: key }),
            ),
          type: (key, data, time) => terminals.type(c.root, key, data, time),
          read: (key) => terminals.read(c.root, key),
        },
      })
    }
    const versionDir = (c) => path.join(data, 'versions', c.id)
    for (const chat of store.chats)
      recover(chat)
        .then((changed) => changed && !runner.active.has(chat.id) && broadcast(chat))
        .catch(() => {})
    for (const chat of store.chats) void entitle(chat).then((changed) => changed && broadcast(chat))
    const restoring = new Set()
    // Kiln runs the local Claude Code. Only the automated tests set KILN_TEST_GATEWAY, which sends
    // new conversations to a mock Anthropic API instead, so they never reach the real service.
    const gateway = process.env.KILN_TEST_GATEWAY ? endpoint(process.env.KILN_TEST_GATEWAY) : ''
    // Beside Claude Code's own files, where the user can also reach them. The tests keep to their profile.
    const instructions = new Instructions(path.join(gateway ? data : home(), 'instructions'), store)
    runner.instructions = (c) => instructions.text(place(c))
    function settings() {
      return {
        cli,
        url: gateway,
        model: gateway ? 'claude-sonnet-4-6' : '',
        hasKey: !!gateway,
        bypass: !!store.get('prefs')?.bypass,
        quiet: !!store.get('prefs')?.quiet,
        look: store.get('prefs')?.look ?? 'system',
        chrome: chrome(),
      }
    }
    const modes = () => [
      'default',
      'acceptEdits',
      'plan',
      'auto',
      ...(store.get('prefs')?.bypass ? ['bypassPermissions'] : []),
    ]
    const sessionHome = (c) => (c.provider === 'custom' ? path.join(data, 'custom') : home())
    // Restores the files changed since a prompt, then drops that prompt and everything after it.
    const undoDir = (c) => path.join(data, 'undo', c.id)
    const unused = (c, session) =>
      session &&
      c.session !== session &&
      !store.chats.some((o) => o.session === session || o.branch?.session === session)
    // Gives up the chance to undo the last rewind, and with it the history that rewind cut off.
    function dropUndo(c) {
      const undo = c.undo
      if (!undo) return
      delete c.undo
      rmSync(undoDir(c), { recursive: true, force: true })
      sweep()
      if (unused(c, undo.session)) void forget(sessionHome(c), undo.session).catch(() => {})
    }
    // Closes what the last turn left open, for what needs the session to itself. Tasks running in the
    // background would end with it, so that is asked first.
    async function release(c) {
      if (c.background?.length) {
        const { response } = await dialog.showMessageBox(win, {
          message: t('继续操作会停止 {count} 个后台任务', { count: c.background.length }),
          detail: c.background.map((task) => task.text).join('\n'),
          buttons: [t('取消'), t('停止并继续')],
          cancelId: 0,
        })
        if (response !== 1) throw Error(t('已取消，后台任务继续运行'))
      }
      await runner.tails.get(c.id)?.cut()
    }
    // For what only reads the session: background tasks do not stand in its way.
    const settled = (c) => (c.background?.length ? undefined : runner.tails.get(c.id)?.cut())
    async function restoreFiles(c, uuid, before) {
      const config = await configFor(c)
      const preview = await rewindFiles(c, config, uuid)
      if (!preview.filesChanged?.length) return
      if (store.chats.some((other) => other.root === c.root && runner.active.has(other.id)))
        throw coded('busy-project', t('同项目还有运行中的任务，请稍后再试'))
      before?.(preview.filesChanged)
      await rewindFiles(c, config, uuid, preview)
    }
    // Restores the files changed since a prompt, then drops that prompt and everything after it.
    // What it overwrites and cuts is kept in chat.undo until the next ordinary send.
    async function cut(c, uuid, code = true) {
      const { index, turn } = checkpoint(c, uuid)
      await release(c)
      let files = []
      let warning
      // Holding the project blocks other sends and restores until the cut is complete.
      restoring.add(c.root)
      try {
        dropUndo(c)
        delete c.redo
        if (code) await restoreFiles(c, uuid, (list) => (files = snapshot(c.root, list, undoDir(c))))
        seal(c.root, files)
      } catch (e) {
        // Files that were already restored stay restorable; anything else leaves them untouched.
        if (!files.length || e.code === 'busy-project') {
          rmSync(undoDir(c), { recursive: true, force: true })
          if (e.code === 'busy-project') throw e
          warning = t('未能检查或恢复文件改动，只回退了对话：{error}', { error: e.message })
        } else {
          seal(c.root, files)
          warning = t('文件恢复未完成，可以撤销回退：{error}', { error: e.message })
        }
      } finally {
        restoring.delete(c.root)
      }
      c.undo = {
        index,
        code,
        text: turn.text || '',
        events: c.events.slice(index),
        files,
        ...Object.fromEntries(['session', 'at', 'branch', 'context'].map((k) => [k, c[k]])),
      }
      truncate(c, index)
      if (warning) c.events.push({ kind: 'notice', tone: 'warn', text: warning })
    }
    // Messages sent during a run wait here. They go out one by one after each successful turn;
    // after a stop, an error or a restart they are held until the user sends one.
    const draining = new Set()
    // Whether a message can join a running turn: commands and Bot tasks need one of their own.
    const joins = (text) => !text.startsWith('/') && !routeBot(text, store.bots).selected.length
    async function drain(c) {
      if (draining.has(c.id) || !c.queue?.length) return
      if (runner.active.has(c.id)) return
      const item = c.queue.find((q) => q.now) ?? (c.status === 'done' ? c.queue[0] : undefined)
      if (!item) return
      draining.add(c.id)
      try {
        const start = await prepare(c, item.text, item.parallel, item.images ?? [])
        c.queue = c.queue.filter((q) => q !== item)
        start()
      } catch (e) {
        delete item.now
        c.status = 'error'
        c.events.push({ kind: 'notice', text: t('排队的消息未能发送：{error}', { error: e.message }) })
        draining.delete(c.id)
        broadcast(c)
      } finally {
        draining.delete(c.id)
      }
    }
    async function configFor(chat) {
      if (chat.provider !== 'custom') return
      if (!gateway) throw Error(t('Kiln 只支持本机 Claude Code，请新建会话继续。'))
      return {
        url: gateway,
        model: settings().model,
        key: 'test-local-only',
        dir: path.join(data, 'custom'),
      }
    }
    const profiles = () => store.bots.map(({ mcpSecret, ...profile }) => profile)
    const readMcp = async (bot) =>
      bot?.mcpSecret
        ? (await safeStorage.decryptStringAsync(Buffer.from(bot.mcpSecret, 'base64'))).result
        : ''
    const actions = {
      async rewind(id, uuid, mode, expected) {
        const c = store.find(id)
        const { index, turn } = checkpoint(c, uuid)
        if (!['preview', 'files', 'chat', 'both'].includes(mode)) throw Error(t('请选择回退方式'))
        // Going on elsewhere from before this prompt leaves the turn that runs here alone.
        if (restoring.has(c.root) || (mode !== 'chat' && runner.active.has(id)))
          throw Error(t('请等待当前操作结束'))
        await (['files', 'both'].includes(mode) ? release(c) : settled(c))
        if (
          mode !== 'preview' &&
          mode !== 'files' &&
          index &&
          !c.events.slice(0, index).findLast((e) => e.kind === 'user' && !e.steer)?.tail
        )
          throw Error(t('上一轮缺少 SDK 消息 ID，无法定位分支起点'))
        if (mode === 'preview') return rewindFiles(c, await configFor(c), uuid)
        if (mode !== 'chat') {
          if (!expected) throw Error(t('请先预览文件变更'))
          if (store.chats.some((other) => other.root === c.root && runner.active.has(other.id)))
            throw coded('busy-project', t('同项目还有运行中的任务，请稍后恢复文件'))
          restoring.add(c.root)
          try {
            await rewindFiles(c, await configFor(c), uuid, expected)
            c.events.push({
              kind: 'assistant',
              text: t('已通过 SDK 恢复检查点文件。请刷新文件栏查看。'),
            })
            broadcast(c)
          } finally {
            restoring.delete(c.root)
          }
        }
        if (mode !== 'files') return { chat: store.branch(c, index), draft: turn.text }
      },
      // A copy of the conversation that continues from its last turn, or from the end of an
      // earlier one when `end` says where that turn stops. A turn still running is left out, prompt and
      // all: the copy would take up the same work, in the same folder.
      async fork(id, end) {
        const c = store.find(id)
        await settled(c)
        if (restoring.has(c.root)) throw Error(t('请等待当前操作结束'))
        if (!c.events.some((e) => e.kind === 'user')) throw Error(t('这个对话还没有内容'))
        const at = Number.isInteger(end) && end > 0 && end < c.events.length ? end : c.events.length
        if (at === c.events.length && runner.active.has(id)) {
          const start = c.events.findLastIndex((e) => e.kind === 'user' && !e.steer)
          if (!c.events.slice(0, start).some((e) => e.kind === 'user'))
            throw Error(t('第一轮还没结束，没有可以分叉的内容，请直接新建会话'))
          return store.branch(c, start)
        }
        if (at < c.events.length && (c.events[at].kind !== 'user' || c.events[at].steer))
          throw Error(t('只能从一轮的结尾分叉'))
        return store.branch(c, at)
      },
      // Puts back the files the last turn changed. The conversation stays as it is.
      async revert(id, uuid) {
        const c = store.find(id)
        const { turn } = checkpoint(c, uuid)
        if (restoring.has(c.root) || runner.active.has(id)) throw Error(t('请等待当前操作结束'))
        await release(c)
        // The checkpoint restores everything since the prompt, so only the last turn is its own.
        if (c.events.findLast((e) => e.kind === 'user' && !e.steer) !== turn)
          throw Error(t('只能撤销最近一轮的文件改动'))
        let restored = false
        restoring.add(c.root)
        try {
          await restoreFiles(c, uuid, () => (restored = true))
        } finally {
          restoring.delete(c.root)
        }
        if (!restored) throw Error(t('没有可以恢复的文件改动'))
        turn.reverted = true
        broadcast(c)
      },
      async contextUsage(id) {
        const c = store.find(id)
        if (runner.active.has(id)) throw Error(t('执行期间显示上一次的统计'))
        return contextUsage(c, await configFor(c), chrome())
      },
      // The plan's usage is the account's, so it needs no conversation. The last answer serves until a
      // fresh one is asked for, and asking while a check runs waits for that check.
      async usage(fresh) {
        if (!cli || gateway) return { available: false }
        if (!fresh && usageCache.value) return usageCache.value
        usageCache.pending ??= planUsage({ provider: 'local', root: data })
          .then((value) => (usageCache.value = value))
          .finally(() => (usageCache.pending = undefined))
        return usageCache.pending
      },
      // One file's change in a turn, from the copies kept when its file tools ran.
      versions(id, first, last) {
        const c = store.find(id)
        if (![first, last].every((v) => typeof v === 'string' && /^[\w-]+$/.test(v)))
          throw Error(t('无效的记录'))
        // A branch carries its parent's events, so its copies may sit in the parent's folder.
        const owner = [c, ...store.chats].find((o) =>
          existsSync(path.join(versionDir(o), last + '.after')),
        )
        return versions(versionDir(owner ?? c), first, last)
      },
      // One file's change in a turn whose copies were not kept, from its tool calls' arguments.
      async fragments(id, calls) {
        const c = store.find(id)
        if (!Array.isArray(calls) || !calls.every((v) => typeof v === 'string'))
          throw Error(t('无效的记录'))
        const tools = calls.map((v) => c.events.find((e) => e.kind === 'tool' && e.id === v))
        const parse = (t) => {
          try {
            return JSON.parse(t.text)
          } catch {}
        }
        const inputs = tools.map((t) => t && parse(t))
        const lost = calls.filter((v, i) => tools[i] && !inputs[i])
        if (lost.length) {
          const full = await toolInputs(c, lost)
          const key = (await configFor(c))?.key
          for (const [i, v] of calls.entries())
            if (!inputs[i] && full.has(v))
              // i18n: zh, the mark that stands for a key in the record
              inputs[i] = key
                ? JSON.parse(JSON.stringify(full.get(v)).replaceAll(key, '[密钥]'))
                : full.get(v)
        }
        return fragments(tools.map((t, i) => ({ name: t?.name, input: inputs[i] })))
      },
      async catalog(id) {
        const chat = store.find(id)
        return catalog(chat, await configFor(chat), chrome())
      },
      async models(id) {
        const chat = store.find(id)
        if (chat.provider !== 'custom') throw Error(t('请选择自定义 API'))
        return gatewayModels(await configFor(chat))
      },
      init: () => ({
        projects: store.projects,
        chats: store.chats,
        bots: profiles(),
        schedules: schedules.list(),
        settings: settings(),
      }),
      async botModels(id, provider) {
        const c = store.find(id)
        const target = { ...c, provider: provider || c.provider }
        const rows =
          target.provider === 'custom'
            ? await gatewayModels(await configFor(target))
            : (await catalog(target)).models
        return rows.map((m) => m.value).filter((name) => name && name !== 'default')
      },
      async botResources(chatId, botId) {
        const catalog = await resources(chatId ? store.find(chatId).root : null)
        return {
          ...catalog,
          servers: catalog.servers.map(({ config, ...info }) => info),
          custom: botId ? await readMcp(store.bot(botId)) : '',
        }
      },
      async checkServers(chatId, provider, ids, custom) {
        const c = store.find(chatId)
        const target = { ...c, provider: provider || c.provider }
        const selected = selectedServers(ids, custom, await resources(c.root))
        if (!Object.keys(selected).length) throw Error(t('请先选择或添加 MCP 服务'))
        return testServers(target, await configFor(target), selected)
      },
      async saveBot(input) {
        const custom = input.custom?.trim() || ''
        parseServers(custom)
        const mcpSecret = custom ? (await safeStorage.encryptStringAsync(custom)).toString('base64') : ''
        store.saveBot({ ...input, mcpSecret })
        return profiles()
      },
      deleteBot(id) {
        store.deleteBot(id)
        return profiles()
      },
      async folder() {
        const result = await dialog.showOpenDialog(win, {
          title: t('选择信任的项目文件夹'),
          properties: ['openDirectory'],
        })
        if (result.canceled) return
        const root = await fs.realpath(result.filePaths[0])
        store.project(root)
        return root
      },
      arrange: (roots) => store.arrange(roots),
      create: (root) => store.open(root, gateway ? 'custom' : 'local'),
      // A new conversation that starts with this message, or none if it cannot be sent.
      async ask(root, text) {
        const chat = store.create(root, gateway ? 'custom' : 'local')
        try {
          ;(await prepare(chat, text))()
        } catch (e) {
          store.remove(chat.id)
          throw e
        }
        return chat
      },
      // Stops the run, drops the record, then clears the SDK history unless a branch still forks from it.
      async remove(id) {
        const c = store.find(id)
        if (restoring.has(c.root)) throw Error(t('请等待文件恢复结束'))
        runner.stop(id, true)
        for (let i = 0; runner.feeds.has(id) || runner.active.has(id); i++) {
          if (i > 100) throw Error(t('任务未能停止，请稍后再删除'))
          await new Promise((done) => setTimeout(done, 100))
        }
        clearTimeout(timers.get(id))
        timers.delete(id)
        delete c.undo
        rmSync(undoDir(c), { recursive: true, force: true })
        rmSync(versionDir(c), { recursive: true, force: true })
        store.remove(id)
        if (c.loose) tidy(c.root)
        sweep()
        const s = c.session
        if (!s || store.chats.some((o) => o.session === s || o.branch?.session === s)) return
        try {
          await forget(sessionHome(c), s)
        } catch (e) {
          return t('对话已删除，但本机会话历史未能清除：{error}', { error: e.message })
        }
      },
      update(id, patch) {
        const c = store.find(id)
        if (typeof patch.title === 'string' && patch.title.trim()) {
          c.title = patch.title.trim().slice(0, 100)
          c.named = true
        }
        for (const k of ['pinned']) if (typeof patch[k] === 'boolean') c[k] = patch[k]
        if (!runner.active.has(id)) {
          // Set by hand from the sidebar; a finished run counts as unread through its status instead.
          if (patch.unread === true) c.unread = true
          if (patch.read) delete c.unread
          if (modes().includes(patch.mode)) c.mode = patch.mode
          if (typeof patch.model === 'string' && c.model !== patch.model.trim()) {
            c.model = patch.model.trim()
            c.effort = ''
            c.actualModel = undefined
          }
          if (patch.effort === '' || efforts.includes(patch.effort)) c.effort = patch.effort
          if (
            !c.session &&
            !c.branch &&
            c.provider !== patch.provider &&
            ['custom', 'local'].includes(patch.provider)
          ) {
            c.provider = patch.provider
            c.model = ''
            c.effort = ''
            c.actualModel = c.commands = c.models = c.endpoint = undefined
          }
          if (patch.read && ['done', 'error'].includes(c.status)) c.status = 'idle'
          // Claude can go on by itself when a background task ends, and then as chosen here. What it
          // does not take now is told again, or asked about, with the next message.
          if (['mode', 'model', 'effort'].some((k) => k in patch))
            void runner.tails
              .get(id)
              ?.adapt()
              .catch(() => {})
        }
        broadcast(c)
      },
      // While a turn runs, a message joins it unless `later` asks for the queue. Commands, Bot
      // tasks and runs that cannot take a message mid-turn are queued either way.
      async send(id, text, parallel, images, later) {
        const c = store.find(id)
        // The user has taken a scheduled run up: from now on it is a conversation like any other.
        delete c.aside
        if (!runner.active.has(id)) return (await prepare(c, text, parallel, images))()
        if (typeof text !== 'string' || (!text.trim() && !images?.length)) throw Error(t('当前无法发送'))
        if ((c.queue?.length ?? 0) >= 20) throw Error(t('排队的消息太多，请先处理一些'))
        const attached = attach(c, images)
        if (
          !later &&
          joins(text.trim()) &&
          runner.steer(
            c,
            text.trim(),
            attached.map((p) => ({ ...keep(p), data: p.data })),
          )
        )
          return
        const kept = attached.map(keep)
        c.queue = [
          ...(c.queue ?? []),
          { id: randomUUID(), text: text.trim(), parallel: parallel === true, images: kept },
        ]
        broadcast(c)
      },
      // Stops the run so that the messages it has not read yet go out at once, as a turn of their own.
      hurry(id) {
        const c = store.find(id)
        for (const e of c.events) if (e.steer === 'pending') e.now = true
        runner.stop(id)
      },
      // op: remove, up, now (send as soon as possible, interrupting the run), edit (hand back to the composer).
      async queued(id, item, op) {
        const c = store.find(id)
        const index = (c.queue ?? []).findIndex((q) => q.id === item)
        if (index < 0) throw Error(t('这条消息已经发送或移除'))
        const entry = c.queue[index]
        let draft
        if (op === 'up' && index) c.queue.splice(index - 1, 2, entry, c.queue[index - 1])
        else if (op === 'now') {
          for (const q of c.queue) delete q.now
          entry.now = true
          runner.stop(id)
        } else if (op === 'remove' || op === 'edit') {
          if (op === 'edit')
            draft = {
              text: entry.text,
              images: (entry.images ?? []).map((p) => ({
                name: p.name,
                type: p.type,
                data: readFileSync(pictureFile(p), 'base64'),
              })),
            }
          c.queue.splice(index, 1)
        }
        broadcast(c)
        sweep()
        return draft
      },
      prefs(patch) {
        const now = { ...store.get('prefs') }
        for (const key of ['bypass', 'quiet', 'chrome'])
          if (typeof patch?.[key] === 'boolean') now[key] = patch[key]
        if (looks.includes(patch?.look)) nativeTheme.themeSource = now.look = patch.look
        store.set('prefs', now)
        return settings()
      },
      instructions: () => instructions.list(),
      instructionCreate: () => instructions.create(),
      instructionWrite: (name, text, base) => instructions.write(name, text, base),
      instructionRename: (name, next) => instructions.rename(name, next),
      instructionRemove: (name) => instructions.remove(name, (file) => shell.trashItem(file)),
      // root: null for every project.
      instructionUse: (name, root, on) => instructions.use(name, root ?? undefined, on),
      // Drops a prompt and everything after it, and hands the prompt back for the composer.
      // scope 'chat' leaves the files as they are.
      async rewindTo(id, uuid, scope) {
        const c = store.find(id)
        const { turn } = checkpoint(c, uuid)
        if (restoring.has(c.root) || runner.active.has(id)) throw Error(t('请等待当前操作结束'))
        const draft = {
          text: turn.text || '',
          images: (turn.images ?? []).map((p) => ({
            name: p.name,
            type: p.type,
            data: readFileSync(pictureFile(p), 'base64'),
          })),
        }
        await cut(c, uuid, scope !== 'chat')
        c.status = 'idle'
        broadcast(c)
        return draft
      },
      // Puts back what the last rewind or edit removed: the conversation and the files it overwrote.
      // Returns the files edited since, unless force is set, so the caller can ask first.
      async undo(id, force) {
        const c = store.find(id)
        const undo = c.undo
        if (!undo) throw Error(t('没有可以撤销的回退'))
        if (restoring.has(c.root) || runner.active.has(id)) throw Error(t('请等待当前操作结束'))
        await release(c)
        const resent = c.events.slice(undo.index).find((e) => e.kind === 'user')
        restoring.add(c.root)
        try {
          const changed = force ? [] : edited(c.root, undo.files)
          if (changed.length) return { changed }
          // A resent prompt may have changed files of its own; those go first.
          if (resent?.checkpoint) await restoreFiles(c, resent.checkpoint)
          putBack(c.root, undo.files, undoDir(c))
        } finally {
          restoring.delete(c.root)
        }
        const dropped = c.session
        c.events = [...c.events.slice(0, undo.index), ...undo.events]
        for (const key of ['session', 'branch', 'context'])
          if (undo[key] === undefined) delete c[key]
          else c[key] = undo[key]
        // The session may have grown a newer branch since, so the old end is named explicitly.
        const at = undo.at ?? c.events.findLast((e) => e.kind === 'user' && e.tail)?.tail
        if (at && !c.branch) c.at = at
        else delete c.at
        c.status = 'idle'
        // A plain rewind can be done again from where it was undone; an edit that was already
        // sent again cannot, since its reply is gone.
        const back = undo.events[0]?.checkpoint
        if (!resent && back) c.redo = { uuid: back, scope: undo.code === false ? 'chat' : undefined }
        delete c.undo
        rmSync(undoDir(c), { recursive: true, force: true })
        broadcast(c)
        sweep()
        if (unused(c, dropped)) void forget(sessionHome(c), dropped).catch(() => {})
        return { text: resent ? undefined : undo.text }
      },
      image(id) {
        const picture = shown().find((p) => p.id === id)
        if (!picture) throw Error(t('图片已不存在'))
        return 'data:' + picture.type + ';base64,' + readFileSync(pictureFile(picture), 'base64')
      },
      // Replaces a sent prompt in place: later turns are dropped and their tracked file edits reverted.
      async edit(id, uuid, text, parallel, expected, images) {
        const c = store.find(id)
        const start = await prepare(c, text, parallel, images, true)
        await cut(c, uuid)
        start(true)
      },
    }
    // Validates and resolves everything a send needs, so callers can still back out before it starts.
    // Stored pictures are read now, while whatever owns them still exists; new ones are checked.
    function attach(c, images = []) {
      if (!Array.isArray(images) || images.length > 20) throw Error(t('一次最多发送 20 张图片'))
      return images.map((p) => {
        if (p?.id) {
          const known = owned(c).find((k) => k.id === p.id)
          if (!known) throw Error(t('图片已不存在'))
          return {
            id: known.id,
            name: known.name,
            type: known.type,
            data: readFileSync(pictureFile(known), 'base64'),
          }
        }
        if (!kinds[p?.type] || typeof p.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(p.data))
          throw Error(t('仅支持 PNG、JPEG、GIF 和 WebP 图片'))
        if (p.data.length > 7e6) throw Error(t('单张图片不能超过 5 MB'))
        return { name: String(p.name || t('图片')).slice(0, 120), type: p.type, data: p.data }
      })
    }
    // Synchronous on purpose: nothing may run between writing a picture and recording its owner.
    function keep({ data, ...p }) {
      if (p.id) return p
      const picture = { ...p, id: randomUUID() }
      writeFileSync(pictureFile(picture), Buffer.from(data, 'base64'))
      return picture
    }
    async function prepare(c, text, parallel = false, images = [], resent = false) {
      const id = c.id
      {
        const attached = attach(c, images)
        if (
          typeof text !== 'string' ||
          (!text.trim() && !attached.length) ||
          runner.active.has(id) ||
          restoring.has(c.root)
        )
          throw Error(t('当前无法发送'))
        const job = routeBot(text.trim(), store.bots)
        job.parallel = parallel === true
        if (!job.task && (job.selected.length || !attached.length))
          throw Error(t('请在 Bot 名称后输入任务'))
        const config = await configFor(c)
        if (job.selected.length) {
          const catalog = await resources(c.root)
          const other = job.selected.some((bot) => bot.provider && bot.provider !== c.provider)
          if (other) {
            const { response } = await dialog.showMessageBox(win, {
              type: 'question',
              buttons: [t('取消'), t('继续发送')],
              defaultId: 0,
              cancelId: 0,
              message: t('本轮 Bot 配置了不同的模型服务'),
              detail: t(
                '部分对话历史、任务和相关文件内容会发给另一服务，回复也会带回原服务。自定义 API 地址为 {url}。确认继续？',
                { url: settings().url },
              ),
            })
            if (response !== 1) throw Error(t('已取消发送'))
          }
          for (const [index, b] of job.selected.entries()) {
            const bot = prepareBot(b, await readMcp(b), catalog)
            const provider = b.provider || c.provider
            if (provider === 'local' && !cli) throw Error(t('未找到本机 Claude Code'))
            if (provider !== c.provider && provider === 'custom')
              bot.providerConfig = await configFor({ ...c, provider })
            job.selected[index] = bot
          }
        }
        // A Bot, or skipping permissions, takes a stream of its own.
        if (!resent && (job.selected.length || !runner.tails.get(id)?.next)) await release(c)
        if (runner.active.has(id) || restoring.has(c.root)) throw Error(t('当前对话或文件恢复正在运行'))
        // An ordinary send builds on the rewound state, so the rewind can no longer be undone.
        return (resend = false) => {
          if (c.root === store.lobby) c.root = newFolder(text)
          delete c.redo
          if (!resend) dropUndo(c)
          if (config) c.endpoint = config.url
          job.images = attached.map((p) => ({ ...keep(p), data: p.data }))
          void runner.run(c, text.trim(), config, job)
        }
      }
    }
    const keptRuns = 50
    // A scheduled task's run is a conversation set apart (aside): it is listed with its task, not in the
    // sidebar, until the user writes in it.
    const schedules = new Schedules(
      store,
      async (task, due) => {
        if (store.chats.some((c) => c.schedule === task.id && runner.active.has(c.id)))
          throw Error(t('上一次还没结束，这次没有运行'))
        if (task.root && !existsSync(task.root))
          throw Error(t('找不到文件夹：{folder}', { folder: task.root }))
        const chat = store.create(task.root, gateway ? 'custom' : 'local')
        Object.assign(chat, {
          title: task.title,
          named: true,
          schedule: task.id,
          aside: true,
          started: Date.now(),
          mode: modes().includes(task.mode) ? task.mode : 'auto',
          ...(gateway ? {} : { model: task.model, effort: task.effort }),
          ...(due && Date.now() - due > 5 * 60000 ? { late: due } : {}),
        })
        try {
          ;(await prepare(chat, task.prompt))()
        } catch (e) {
          store.remove(chat.id)
          throw e
        }
        void clear(task.id)
        return chat
      },
      (list) => told(list),
    )
    const told = (list, gone = []) => {
      if (win && !win.isDestroyed()) win.webContents.send('schedules', list, gone)
    }
    // A task that runs often would pile up conversations without end: beyond the latest runs, those the
    // user neither pinned nor went on with are deleted.
    async function clear(id) {
      const old = store.chats
        .filter((c) => c.schedule === id && c.aside && !c.pinned)
        .sort((a, b) => b.started - a.started)
        .slice(keptRuns)
        .filter((c) => !runner.active.has(c.id) && !c.background?.length)
      for (const c of old) {
        try {
          await actions.remove(c.id)
          told(schedules.list(), [c.id])
        } catch (e) {
          console.error(e)
        }
      }
    }
    const openers = [
      { id: 'cursor', name: 'Cursor', command: 'cursor' },
      { id: 'code', name: 'VS Code', command: 'code' },
      { id: 'explorer' },
      { id: 'wt', name: 'Windows Terminal', command: 'wt', terminal: true },
    ]
    let found
    Object.assign(actions, {
      saveSchedule: (task) => schedules.save(task),
      removeSchedule(id) {
        schedules.remove(id)
        // With its task gone a run at work, or one the user has not seen, would be nowhere to be found.
        for (const c of store.chats) {
          if (c.schedule !== id || !c.aside || c.status === 'idle') continue
          delete c.aside
          broadcast(c)
        }
      },
      runSchedule: (id) => schedules.run(id),
      answer: (id, request, decision) => runner.answer(store.find(id), request, decision),
      stop: (id) => runner.stop(id),
      // Without a task, all that run in the background.
      endTasks: (id, task) => runner.endTasks(store.find(id), task),
      taskOutput: (id, task) => runner.taskOutput(store.find(id), task),
      tree: (id, dir) => tree(store.find(id).root, dir),
      search: (id, term) => search(store.find(id).root, term),
      mentions: (id, term) => mentions(store.find(id).root, term),
      grep: (id, text, options) => grep(store.find(id).root, text, options),
      changes: (id) => changes(store.find(id).root),
      branch: (id) => branch(store.find(id).root),
      // The interface language, for the errors, dialogs and notifications sent from here.
      language: (value) => store.set('language', setLanguage(value)),
      // The window navigates nowhere on its own (will-navigate is refused), so a reload, after the
      // language changes, is done from here.
      reload: () => void setTimeout(() => win?.webContents.reload(), 0),
      read: (id, file, diff) => read(...reach(store.find(id), file), diff),
      // The programs a project folder can be opened in: those of these found on this machine.
      apps: () =>
        (found ??= Promise.all(
          openers.map(
            (o) =>
              new Promise((resolve) =>
                o.command
                  ? execFile('where', [o.command], { windowsHide: true }, (e) => resolve(e ? null : o))
                  : resolve(o),
              ),
          ),
        ).then((list) => list.filter(Boolean))).then((list) =>
          list.map(({ id, name }) => ({ id, name: name ?? t('文件资源管理器') })),
        ),
      async openWith(id, app) {
        const root = store.find(id).root
        const opener = openers.find((o) => o.id === app)
        if (!opener) throw Error(t('未知的打开方式'))
        if (!opener.command) {
          const failed = await shell.openPath(root)
          if (failed) throw Error(failed)
          return
        }
        // Editors install a .cmd launcher, which only a shell can start.
        const child = opener.terminal
          ? spawn(opener.command, ['-d', root], { detached: true, stdio: 'ignore' })
          : spawn(opener.command + ' "' + root + '"', {
              shell: true,
              detached: true,
              stdio: 'ignore',
              windowsHide: true,
            })
        child.on('error', () => {})
        child.unref()
      },
      // A terminal in the project folder: on macOS the system Terminal; on Windows, Windows
      // Terminal when installed, else PowerShell.
      async terminal(id) {
        const root = store.find(id).root
        if (process.platform === 'darwin') {
          const child = spawn('open', ['-a', 'Terminal', root], { detached: true, stdio: 'ignore' })
          child.on('error', () => {})
          child.unref()
          return
        }
        const wt = await new Promise((resolve) =>
          execFile('where', ['wt'], { windowsHide: true }, (e) => resolve(!e)),
        )
        const child = wt
          ? spawn('wt', ['-d', root], { detached: true, stdio: 'ignore' })
          : spawn('cmd.exe', ['/c', 'start', '""', 'powershell.exe', '-NoExit'], {
              cwd: root,
              detached: true,
              stdio: 'ignore',
              windowsHide: true,
            })
        child.on('error', () => {})
        child.unref()
      },
      // The terminals under the conversation, kept for each folder. A conversation that has no folder of
      // its own yet stands in Kiln's own one, which is nothing to show the user: home it is.
      terminalLook: () => hyper(),
      terminalList: (id) => terminals.list(store.find(id).root),
      terminalOpen(id, key, cols, rows, from) {
        const root = store.find(id).root
        const cwd = root === store.lobby ? os.homedir() : root
        if (!existsSync(cwd)) throw Error(t('找不到文件夹：{folder}', { folder: cwd }))
        return terminals.open(key, { root, cwd, from, cols, rows, locale: app.getLocale() })
      },
      terminalWrite: (key, data) => terminals.write(key, data),
      terminalResize: (key, cols, rows) => terminals.resize(key, cols, rows),
      terminalDrawn: (key, length) => terminals.drawn(key, length),
      terminalClear: (key) => terminals.clear(key),
      terminalFiles: (key, names) => terminals.files(key, names),
      terminalFocus: (on) => void (inTerminal = !!on),
      fileFocus: (on) => void (inFile = !!on),
      // Whether it was closed: a command still running there is asked about first.
      async terminalClose(key) {
        if (terminals.busy(key)) {
          const { response } = await dialog.showMessageBox(win, {
            message: t('关闭这个终端会停止里面正在运行的命令'),
            buttons: [t('继续运行'), t('停止并关闭')],
            cancelId: 0,
          })
          if (response === 0) return false
        }
        terminals.close(key)
        return true
      },
      // Moves the conversation to another project, or out of any when root is empty. The other blank
      // conversations found there are named too: moving a blank one would leave two side by side.
      async move(id, root) {
        const c = store.find(id)
        if (root && !store.projects.includes(root)) throw Error(t('请先添加项目'))
        if (runner.active.has(id) || restoring.has(c.root)) throw Error(t('请等待当前操作结束'))
        if (place(c) === root) return { chat: c, spare: [] }
        await release(c)
        const spare = blank(c) ? store.blanks(root).map((o) => o.id) : []
        const target = root || (c.events.length ? newFolder(c.title) : store.lobby)
        // A pending undo belongs to the old folder; it is cleared while that still applies.
        dropUndo(c)
        const { root: old, loose } = c
        rebase(c, target)
        if (root) delete c.loose
        else c.loose = true
        if (loose) tidy(old)
        if (c.events.length)
          c.events.push({
            kind: 'notice',
            tone: 'info',
            text: root
              ? t('已移到项目 {name}。Claude 记得上面的对话，之后在 {folder} 中工作。', {
                  name: path.basename(root),
                  folder: root,
                })
              : t('已移出项目。Claude 记得上面的对话，之后在 {folder} 中工作。', { folder: target }),
          })
        broadcast(c)
        return { chat: c, spare }
      },
      // Showing a file in Finder neither reads nor changes it, so files Claude edited outside the
      // project can be shown too; reading and writing stay limited to the project.
      async reveal(id, file) {
        if (typeof file !== 'string' || file.includes('\0')) throw Error(t('找不到文件'))
        const full = path.resolve(store.find(id).root, file)
        await fs.access(full).catch(() => {
          throw Error(t('找不到文件'))
        })
        shell.showItemInFolder(full)
      },
      page: (id, file, force) => pages.open(...reach(store.find(id), file), force),
      // The program for web addresses, not the one for .html files, which may be an editor.
      async browse(id, file) {
        if (typeof file !== 'string' || !isPage(file)) throw Error(t('只能预览 HTML 文件'))
        const full = await resolveFile(...reach(store.find(id), file))
        const browser = await app.getApplicationInfoForProtocol('https://').catch(() => {})
        if (process.platform === 'darwin' && browser?.path)
          return void (await promisify(execFile)('open', ['-a', browser.path, full]))
        const failed = await shell.openPath(full)
        if (failed) throw Error(failed)
      },
    })
    const pages = new Pages()
    protocol.handle(scheme, (request) =>
      pages.serve(request, (url, init) =>
        net.fetch(url, { ...init, bypassCustomProtocolHandlers: true }),
      ),
    )
    ipcMain.handle('workspace', async (event, op, ...args) => {
      if (event.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(actions, op))
        throw Error(t('未知请求'))
      try {
        return { value: await actions[op](...args) }
      } catch (e) {
        return { error: e.message }
      }
    })
    function open() {
      // Windows only shows notifications for apps that name themselves.
      app.setAppUserModelId('Kiln')
      win = new BrowserWindow({
        width: 1360,
        height: 890,
        minWidth: 760,
        minHeight: 550,
        backgroundColor: ground(),
        autoHideMenuBar: true,
        ...(unseen ? { show: false, opacity: 0, focusable: false } : {}),
        // On macOS the sidebar runs up to the top edge, with the window's buttons on its first row
        // (46px high, see layout.css). Windows keeps its own title bar.
        ...(process.platform === 'darwin'
          ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 } }
          : {}),
        webPreferences: {
          preload: path.join(base, 'preload.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: !unseen,
        },
      })
      if (unseen) {
        win.setIgnoreMouseEvents(true)
        win.showInactive()
      }
      win.removeMenu()
      // In full screen macOS hides the window's buttons, and the room kept for them goes too.
      const full = (on) => win.webContents.send('fullscreen', on)
      win.on('enter-full-screen', () => full(true))
      win.on('leave-full-screen', () => full(false))
      win.webContents.on('did-finish-load', () => full(win.isFullScreen()))
      // A web or mail address in a reply opens outside, in the program the system has for it.
      win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => {})
        return { action: 'deny' }
      })
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      win.webContents.on('did-start-navigation', (e) => {
        if (!e.isMainFrame || e.isSameDocument) return
        inTerminal = inFile = false
        terminals.detach()
      })
      // ⌘W closes an open file, as it does a terminal's tab (Terminal.tsx), and never the window. The
      // page of a file keeps its keys to itself, so this is told from here.
      win.webContents.on('before-input-event', (e, input) => {
        const close = mac && input.meta && input.key.toLowerCase() === 'w'
        if (!close || inTerminal || !inFile) return
        e.preventDefault()
        if (input.type === 'keyDown' && !input.isAutoRepeat) win.webContents.send('closeFile')
      })
      // A page in the file panel moves between the project's pages; its links to the web open outside.
      // index.html lets frames go to the web only so that such a link gets as far as here.
      win.webContents.on('will-frame-navigate', (e) => {
        if (e.isMainFrame || e.frame?.parent !== win.webContents.mainFrame) return
        if (e.url.startsWith(scheme + ':')) return
        e.preventDefault()
        if (/^(https?|mailto):/i.test(e.url)) shell.openExternal(e.url).catch(() => {})
      })
      // Only writing to the clipboard is allowed; everything else a page can ask for is refused.
      win.webContents.session.setPermissionRequestHandler((_wc, permission, done) =>
        done(permission === 'clipboard-sanitized-write'),
      )
      win.on('close', (e) => {
        if (mac && !quitting) {
          e.preventDefault()
          return putAway()
        }
        const tasks = store.chats.some((c) => c.background?.length)
        if (!runner.active.size && !tasks && !terminals.busy()) return
        // The question belongs to the window, which may be put away.
        if (mac) present()
        const stops = dialog.showMessageBoxSync(win, {
          message: runner.active.size
            ? mac
              ? t('退出 Kiln 会停止所有正在运行的对话')
              : t('关闭窗口会停止所有正在运行的对话')
            : tasks
              ? mac
                ? t('退出 Kiln 会停止正在运行的后台任务')
                : t('关闭窗口会停止正在运行的后台任务')
              : mac
                ? t('退出 Kiln 会停止终端里正在运行的命令')
                : t('关闭窗口会停止终端里正在运行的命令'),
          buttons: [t('继续运行'), mac ? t('停止并退出') : t('停止并关闭')],
          cancelId: 0,
        })
        if (stops) return
        e.preventDefault()
        quitting = false
      })
      win.loadFile(path.join(base, '../../dist/index.html'))
    }
    open()
    // The first look waits for the window, to which what was missed is then shown.
    const tick = () => void schedules.tick().catch(console.error)
    win.webContents.once('did-finish-load', () => {
      setTimeout(tick, 3000)
      setInterval(tick, 15000).unref()
    })
    app.on('window-all-closed', () => app.quit())
    app.on('will-quit', () => {
      terminals.stop()
      for (const id of [...runner.active.keys(), ...runner.tails.keys()]) runner.stop(id, true)
    })
  })
  .catch((err) => {
    console.error(err)
    app.exit(1)
  })
