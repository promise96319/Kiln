// The terminals under the conversation: the tabs of a folder, each with a shell, shared by the
// conversations working there. A shell keeps running while its panel is hidden and while the window reloads.
import { accessSync, chmodSync, constants, existsSync, readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'
import { resolveFile } from './files.mjs'
import { plain } from '../shared/screen.mjs'

const require = createRequire(import.meta.url)
const windows = process.platform === 'win32'

let pty
function load() {
  if (pty) return pty
  // node-pty is published with its macOS helper not executable, and no shell starts without it.
  if (!windows) {
    const root = path.dirname(require.resolve('node-pty/package.json'))
    for (const folder of ['build/Release', `prebuilds/${process.platform}-${process.arch}`]) {
      const helper = path.join(root, folder, 'spawn-helper')
      if (!existsSync(helper)) continue
      try {
        accessSync(helper, constants.X_OK)
      } catch {
        chmodSync(helper, 0o755)
      }
    }
  }
  return (pty = require('node-pty'))
}

// What a new shell inherits: the user's environment, without what is only about Kiln itself or about a
// tmux or screen pane Kiln was started from. An app opened from Finder has no LANG, and without one
// zsh shows Chinese file names as question marks.
export function environment(from = process.env, locale = '') {
  const env = { ...from }
  for (const key of Object.keys(env))
    if (/^(ELECTRON_RUN_AS_NODE|CLAUDECODE|KILN_.*|TMUX|TMUX_PANE|STY|WINDOW)$/i.test(key))
      delete env[key]
  if (!windows && !env.LANG && !env.LC_ALL) {
    const own = locale.replace('-', '_') + '.UTF-8'
    env.LANG = existsSync('/usr/share/locale/' + own) ? own : 'en_US.UTF-8'
  }
  return { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Kiln' }
}

// How the user's Hyper looks, so that the terminal here looks the same; nothing when there is no Hyper.
// hyper.json is where Hyper 4 keeps its settings, .hyper.js where versions before it do.
const hypers = () =>
  windows
    ? ['hyper.json', '.hyper.js'].map((f) => path.join(process.env.APPDATA ?? os.homedir(), 'Hyper', f))
    : [
        path.join(os.homedir(), 'Library', 'Application Support', 'Hyper', 'hyper.json'),
        path.join(os.homedir(), '.hyper.js'),
      ]
export function hyper(files = hypers()) {
  const file = files.find((f) => existsSync(f))
  if (!file) return
  try {
    const text = readFileSync(file, 'utf8')
    const module = { exports: {} }
    // Hyper's own settings file is a script; it is given nothing to work with but its exports.
    if (file.endsWith('.json')) module.exports = JSON.parse(text)
    else vm.runInNewContext(text, { module, exports: module.exports }, { timeout: 500 })
    const c = module.exports.config
    if (!c || typeof c !== 'object') return
    const string = (v) => (typeof v === 'string' && v ? v : undefined)
    const number = (v) => (Number.isFinite(v) ? v : undefined)
    const colors = Object.entries(c.colors ?? {}).filter(([, v]) => string(v))
    return {
      fontSize: number(c.fontSize),
      fontFamily: string(c.fontFamily),
      lineHeight: number(c.lineHeight),
      letterSpacing: number(c.letterSpacing),
      cursorShape: string(c.cursorShape)?.toLowerCase(),
      cursorBlink: c.cursorBlink === true,
      cursor: string(c.cursorColor),
      cursorAccent: string(c.cursorAccentColor),
      foreground: string(c.foregroundColor),
      background: string(c.backgroundColor),
      selection: string(c.selectionColor),
      colors: Object.fromEntries(colors),
    }
  } catch {
    // Settings that cannot be read leave the terminal in Kiln's own colours.
  }
}

// Output kept for a window that reloads, and how much may be on its way to the page before the shell is
// made to wait: a command that prints without end would otherwise pile up faster than it is drawn.
const KEEP = 1_000_000
const AHEAD = 500_000
const size = (n, least) => Math.max(least, Math.min(1000, Math.floor(Number(n)) || 0))

const run = promisify(execFile)
const nameOf = (program) => path.basename(program).replace(/^-/, '')
// The program that has the terminal. Unknown once the first program of a pipeline has ended, though the
// rest go on, and for a moment as the shell itself ends.
const inFront = (s) => s.process.process && nameOf(s.process.process)
// Windows does not say which program has a terminal, nor in which folder a shell is.
const running = (s) => !windows && !s.names.has(inFront(s))

// The folder a process is in.
async function folderOf(pid) {
  if (windows) return
  try {
    if (process.platform === 'linux') return await fs.readlink(`/proc/${pid}/cwd`)
    const { stdout } = await run('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
      timeout: 3000,
      env: { LC_ALL: 'en_US.UTF-8' }, // else it writes Chinese names as numbers
    })
    return stdout.match(/^n(\/.*)$/m)?.[1]
  } catch {}
}
// The command that has the terminal, as it was given: "npm run dev" says more than "node". In a pipeline
// it is the first still running. None when it is the shell itself under another name, as macOS runs bash
// for sh.
async function commandOf(s) {
  try {
    const { stdout } = await run('ps', ['-ww', '-o', 'pgid=,tpgid=,command=', '-t', s.process.ptsName], {
      timeout: 3000,
    })
    for (const line of stdout.split('\n')) {
      const [, group, front, command] = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/) ?? []
      if (Number(front) === s.process.pid) {
        const name = inFront(s)
        if (name) s.names.add(name)
        return
      }
      if (group && group === front) return command.replace(/^\S*\//, '').slice(0, 200)
    }
  } catch {}
  return inFront(s)
}

// Whether a command has the terminal, sure even of one that is a shell too, such as `sh build.sh`: whether
// the shell's own group of processes is behind another.
async function taken(s) {
  if (windows) return false
  if (running(s)) return true
  try {
    const { stdout } = await run('ps', ['-o', 'tpgid=', '-p', String(s.process.pid)], { timeout: 3000 })
    return Number(stdout) > 0 && Number(stdout) !== s.process.pid
  } catch {
    return false
  }
}

export class Terminals {
  // send(key, event): { at, data } for output, at being its place in all the shell has printed;
  // { name, cwd, command } for the folder it is in and what runs there; { exit, early } once the shell
  // has ended, early when it failed as good as at once.
  constructor(send) {
    this.send = send
    this.shells = new Map()
  }
  // Starts a shell for a folder's conversations, or finds the one already running and what it has
  // printed. A new one starts in cwd, or where the shell `from` is.
  async open(key, { root, cwd, from, cols, rows, locale }) {
    let s = this.shells.get(key)
    if (s) {
      this.flush(key, s)
      s.behind = 0
      s.process.resume()
      this.resize(key, cols, rows)
    } else {
      const beside = this.shells.get(from)
      const there = beside && (await folderOf(beside.process.pid))
      if (there && existsSync(there)) cwd = there
      const program = windows ? 'powershell.exe' : process.env.SHELL || os.userInfo().shell || '/bin/zsh'
      s = {
        root,
        names: new Set([nameOf(program)]),
        kept: '',
        end: 0,
        waiting: '',
        behind: 0,
        started: Date.now(),
        about: {},
      }
      s.process = load().spawn(program, windows ? [] : ['-l'], {
        name: 'xterm-256color',
        cols: size(cols, 2),
        rows: size(rows, 1),
        cwd,
        env: environment(process.env, locale),
      })
      this.shells.set(key, s)
      s.process.onData((data) => {
        s.waiting += data
        s.timer ??= setTimeout(() => this.flush(key, s), 8)
        s.looking ??= setTimeout(() => this.look(key, s), 250)
      })
      s.process.onExit(({ exitCode }) => {
        this.flush(key, s)
        if (this.shells.get(key) !== s) return
        this.shells.delete(key)
        this.send(key, { exit: exitCode, early: exitCode !== 0 && Date.now() - s.started < 2000 })
      })
    }
    s.shown = true
    return { kept: s.kept, end: s.end }
  }
  // The shells of a folder's conversations, in the order they were opened.
  list(root) {
    return [...this.shells].filter(([, s]) => s.root === root).map(([id, s]) => ({ id, ...s.about }))
  }
  // Tells where a shell is and what runs in it, if that has changed. Asking takes a program of its own,
  // so it is done when a line has been entered (sure) or a command has begun or ended.
  async look(key, s, sure = s.entered) {
    clearTimeout(s.looking)
    s.looking = undefined
    if (windows || this.shells.get(key) !== s) return
    s.entered = false
    const busy = running(s)
    if (!sure && s.about.cwd && busy === !!s.about.command) return
    const command = busy ? await commandOf(s) : undefined
    const about = command
      ? { ...s.about, command }
      : { cwd: (await folderOf(s.process.pid)) ?? s.about.cwd }
    if (about.cwd) about.name = about.cwd === os.homedir() ? '~' : path.basename(about.cwd) || about.cwd
    if (this.shells.get(key) !== s || JSON.stringify(about) === JSON.stringify(s.about)) return
    s.about = about
    this.send(key, about)
  }
  // Output goes to the page a few milliseconds' worth at a time.
  flush(key, s) {
    clearTimeout(s.timer)
    s.timer = undefined
    const data = s.waiting
    if (!data) return
    s.waiting = ''
    const at = s.end
    s.end += data.length
    s.kept += data
    // Cut at a line, so that what is left does not begin inside a colour code.
    if (s.kept.length > KEEP * 1.5) s.kept = s.kept.slice(s.kept.indexOf('\n', s.kept.length - KEEP) + 1)
    if (!s.shown) return
    this.send(key, { at, data })
    s.behind += data.length
    if (s.behind > AHEAD) s.process.pause()
  }
  // The page has drawn this much more.
  drawn(key, length) {
    const s = this.shells.get(key)
    if (!s) return
    s.behind = Math.max(0, s.behind - length)
    if (s.behind < AHEAD / 2) s.process.resume()
  }
  // The page is gone, or does not show this shell yet. Nothing will be drawn until it opens the shells
  // again, so none waits for that.
  detach(key) {
    for (const s of key ? [this.shells.get(key)] : this.shells.values()) {
      s.shown = false
      s.behind = 0
      s.process.resume()
    }
  }
  write(key, data) {
    const s = this.shells.get(key)
    if (!s) return
    s.process.write(String(data))
    if (!/[\r\n]/.test(data)) return
    s.entered = true
    clearTimeout(s.later)
    s.later = setTimeout(() => this.look(key, s, true), 1200)
  }
  // The rest is for Claude (tools.mjs), in the terminals of one folder. Those it opened are marked as its
  // own; a command goes into another only when that one is named, as the user may be typing there.
  shell(root, key) {
    const s = this.shells.get(key)
    if (s?.root !== root) throw Error('There is no such terminal. terminal_read lists them.')
    return s
  }
  async say(key, s) {
    const command = (await taken(s)) ? ((await commandOf(s)) ?? '') : undefined
    if (this.shells.get(key) === s) return { id: key, yours: !!s.claude, command }
  }
  // What a shell has printed since a place in all it has printed, or lately.
  since(s, from = 0) {
    const text = plain(
      (s.kept + s.waiting).slice(-Math.max(0, s.end + s.waiting.length - from) || Infinity),
    )
    return text.length > 8000 ? '…' + text.slice(-8000) : text
  }
  // Until nothing runs in the shell and it has gone quiet, or the time is over.
  async quiet(key, s, time, least = 400) {
    const start = Date.now()
    let end = -1
    let still = start
    while (this.shells.get(key) === s && Date.now() - start < time) {
      await new Promise((done) => setTimeout(done, 50))
      const now = s.end + s.waiting.length
      if (now !== end) [end, still] = [now, Date.now()]
      if (Date.now() - start >= least && Date.now() - still >= 250 && !(await taken(s))) return
    }
  }
  // begin: starts a shell under the key it is given. front: told which one is used, before it is.
  async run(root, command, key, time, begin, front) {
    let s = key ? this.shell(root, key) : undefined
    if (s && (await taken(s)))
      throw Error('Something is running in that terminal. Leave the terminal out to use another.')
    if (!s)
      for (const [id, one] of [...this.shells].reverse())
        if (one.root === root && one.claude && !(await taken(one))) {
          ;[key, s] = [id, one]
          break
        }
    if (!s) {
      key = randomUUID().slice(0, 8)
      await begin(key)
      s = this.shell(root, key)
      s.claude = true
      // What is typed before the shell is ready may be lost.
      const start = Date.now()
      while (!s.end && !s.waiting && Date.now() - start < 5000)
        await new Promise((done) => setTimeout(done, 50))
      await this.quiet(key, s, 5000)
    }
    s.used = Date.now()
    front?.(key)
    const from = s.end + s.waiting.length
    // What the user may have left at the prompt is not part of the command.
    if (!s.claude && !windows) this.write(key, '\x15')
    this.write(key, command.replace(/\r?\n/g, '\r') + '\r')
    await this.quiet(key, s, time)
    await this.look(key, s, true)
    return { shell: await this.say(key, s), text: this.since(s, from) }
  }
  async type(root, key, data, time) {
    const s = this.shell(root, key)
    s.used = Date.now()
    const from = s.end + s.waiting.length
    this.write(key, data)
    await this.quiet(key, s, Math.max(300, time), 300)
    await this.look(key, s, true)
    return { shell: await this.say(key, s), text: this.since(s, from) }
  }
  async read(root, key) {
    const all = [...this.shells].filter(([, s]) => s.root === root)
    const list = (await Promise.all(all.map(([id, s]) => this.say(id, s)))).filter(Boolean)
    if (key) this.shell(root, key)
    else key = all.filter(([, s]) => s.used).sort(([, a], [, b]) => b.used - a.used)[0]?.[0]
    key ??= all.at(-1)?.[0]
    if (!key) return { list }
    const s = this.shells.get(key)
    return { list, shell: await this.say(key, s), text: this.since(s) }
  }
  resize(key, cols, rows) {
    this.shells.get(key)?.process.resize(size(cols, 2), size(rows, 1))
  }
  // Forgets what was printed, once the user has cleared the screen.
  clear(key) {
    const s = this.shells.get(key)
    if (s) s.kept = ''
  }
  // The files of the project that a shell's output names, each given as the paths to try: from the folder
  // the shell is in, then from the project's own. What is no such file comes back as null.
  async files(key, names) {
    const s = this.shells.get(key)
    if (!s) return []
    const root = await fs.realpath(s.root).catch(() => s.root)
    const cwd = s.about.cwd ?? root
    const find = async (paths) => {
      for (const file of paths)
        for (const base of new Set([cwd, root]))
          try {
            const real = await fs.realpath(path.resolve(base, file))
            const rel = path.relative(root, real)
            await resolveFile(root, rel)
            if ((await fs.stat(real)).isFile()) return rel.split(path.sep).join('/')
          } catch {}
      return null
    }
    return Promise.all(names.slice(0, 50).map(find))
  }
  // The command running in a shell, or in any of them.
  busy(key) {
    const list = key ? [this.shells.get(key)] : [...this.shells.values()]
    return list.some((s) => s && running(s))
  }
  close(key) {
    const s = this.shells.get(key)
    if (!s) return
    this.shells.delete(key)
    this.end(s)
  }
  end(s) {
    for (const timer of [s.timer, s.looking, s.later]) clearTimeout(timer)
    try {
      s.process.resume()
      s.process.kill()
    } catch {}
  }
  stop() {
    for (const s of this.shells.values()) this.end(s)
    this.shells.clear()
  }
}
