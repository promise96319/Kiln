import fs from 'node:fs/promises'
import { mkdirSync, writeFileSync, copyFileSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { t } from '../shared/i18n.mjs'
import { isComplex, matcher } from '../shared/filter.mjs'

const run = promisify(execFile)
const mb = 1024 * 1024
const limit = 2 * mb
// Pictures may be larger than text: a screenshot of a whole high-resolution screen passes 2 MB.
const pictureLimit = 20 * mb
const images = { '.png': 'png', '.jpeg': 'jpeg', '.jpg': 'jpeg', '.gif': 'gif', '.webp': 'webp' }
const imageType = (file) => images[path.extname(file).toLowerCase()]
const limitOf = (file) => (imageType(file) ? pictureLimit : limit)
const ignore = new Set(['.git', 'node_modules', '.next', 'dist', '.venv', '__pycache__'])
export async function resolveFile(root, file) {
  if (typeof file !== 'string' || file.includes('\0') || file.includes(':') || path.isAbsolute(file))
    throw Error(t('请使用项目内的相对路径'))
  const full = await fs.realpath(path.resolve(root, file)).catch((err) => {
    // The code stays, for callers that expect a file may be gone.
    if (err.code === 'ENOENT') throw Object.assign(Error(t('找不到文件')), { code: err.code })
    throw err
  })
  // Both sides resolved: on macOS /var and /tmp are links to /private/..., so comparing a real
  // path with the root as given would put every file outside the project.
  const rel = path.relative(await fs.realpath(root), full)
  if (path.isAbsolute(rel) || rel.split(path.sep).some((p) => p === '..' || p.toLowerCase() === '.git'))
    throw Error(t('无法访问项目之外的路径或 Git 内部目录'))
  return full
}
// Makes a folder named after a message, for a conversation outside any project, and returns its path.
// Claude Code files a folder's records under its path with all but plain letters and digits replaced by
// dashes, so two Chinese names of one length would share them. Such names get a number as well.
export function scratch(parent, text) {
  const key = (name) => name.replace(/[^a-z0-9]/gi, '-').toLowerCase()
  const words = [...text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-/, '')].slice(0, 24).join('')
  const name = words.replace(/-$/, '')
  // Names Windows keeps for itself cannot be folders.
  const base = !name || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? 'chat' : name
  mkdirSync(parent, { recursive: true })
  const taken = new Set(readdirSync(parent).map(key))
  let folder = base
  for (let i = 2; taken.has(key(folder)); i++) folder = base + '-' + i
  mkdirSync(path.join(parent, folder))
  return realpathSync(path.join(parent, folder))
}
export async function tree(root, dir = '') {
  const files = await fs.readdir(await resolveFile(root, dir), { withFileTypes: true })
  return files
    .filter((f) => !ignore.has(f.name) && (f.isDirectory() || f.isFile()))
    .map((f) => ({ dir: f.isDirectory(), name: f.name, path: dir ? dir + '/' + f.name : f.name }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
}
// Every file under the root, breadth first, up to a ceiling that keeps a huge tree from stalling.
async function walk(root, visit, includeDirs = false) {
  const dirs = ['']
  for (let i = 0; i < dirs.length && i < 1500; i++) {
    for (const f of await tree(root, dirs[i]).catch(() => [])) {
      if (f.dir) dirs.push(f.path)
      if ((!f.dir || includeDirs) && (await visit(f)) === false) return
    }
  }
}
// How well a file answers to the typed letters, 0 the best and -1 not at all.
function nameRank(f, want) {
  const name = f.name.toLowerCase()
  if (name.startsWith(want)) return 0
  if (name.includes(want)) return 1
  if (f.path.toLowerCase().includes(want)) return 2
  let at = -1
  for (const letter of want) if ((at = name.indexOf(letter, at + 1)) < 0) return -1
  return 3
}
const byRank = (a, b) => a.rank - b.rank || a.path.length - b.path.length || a.path.localeCompare(b.path)
// Files whose name the typed letters pick out. A run of letters beats scattered ones, and a match
// in the name beats one that needs the folders. Several words and patterns are read as shared/filter.mjs
// says, and find files only.
export async function search(root, term) {
  const picks = isComplex(term) && matcher(term)
  const want = term.toLowerCase().replace(/\s+/g, '')
  // Nothing typed yet: what lies at the top of the project, hidden files last.
  if (!want) {
    const hidden = (f) => Number(f.name.startsWith('.'))
    return (await tree(root)).sort((a, b) => hidden(a) - hidden(b)).slice(0, 100)
  }
  const found = []
  await walk(
    root,
    (f) => {
      if (picks) {
        if (!f.dir && picks(f.path)) found.push({ ...f, rank: 0 })
        return found.length < 2000
      }
      const rank = nameRank(f, want)
      if (rank >= 0) found.push({ ...f, rank })
      return found.length < 2000
    },
    true,
  )
  return found
    .sort(byRank)
    .slice(0, 100)
    .map(({ rank, ...f }) => f)
}
// What an @ in a message may name: as search, but files Git ignores (builds, test output) only count when
// nothing else fits. Without Git it is the same as search.
export async function mentions(root, term) {
  const want = term.toLowerCase()
  const listed =
    want && (await git(root, 'ls-files', '-coz', '--exclude-standard').catch(() => undefined))
  if (!listed) return search(root, term)
  const all = new Map()
  for (const line of listed.toString().split('\0').filter(Boolean)) {
    // A repository inside this one is listed as its folder.
    const parts = line.replace(/\/$/, '').split('/')
    for (let i = parts.length; i > 0; i--) {
      const file = parts.slice(0, i).join('/')
      if (all.has(file)) break
      all.set(file, { path: file, name: parts[i - 1], dir: i < parts.length || line.endsWith('/') })
    }
  }
  const found = [...all.values()]
    .map((f) => ({ ...f, rank: nameRank(f, want) }))
    .filter((f) => f.rank >= 0)
    .sort(byRank)
    .slice(0, 40)
  // Git still lists files deleted since the last commit.
  const there = await Promise.all(
    found.map((f) =>
      fs.access(path.join(root, f.path)).then(
        () => true,
        () => false,
      ),
    ),
  )
  const left = found.filter((_, i) => there[i]).map(({ rank, ...f }) => f)
  return left.length ? left : search(root, term)
}
// Lines that contain the text, grouped by file; within: only in the files this filter picks. Stops early on
// a large project and says so.
export async function grep(
  root,
  text,
  { exact = false, word = false, regex = false, within = '' } = {},
) {
  if (typeof text !== 'string' || !text) return { files: [], total: 0, capped: false }
  const picks = matcher(within)
  let pattern
  try {
    const source = regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    pattern = new RegExp(word ? '\\b(?:' + source + ')\\b' : source, exact ? 'g' : 'gi')
  } catch {
    throw Error(t('正则表达式无效'))
  }
  const files = []
  let total = 0
  let capped = false
  const until = Date.now() + 4000
  await walk(root, async (f) => {
    if (Date.now() > until || total >= 200 || files.length >= 60) return ((capped = true), false)
    if (imageType(f.name) || !picks(f.path)) return
    let content
    try {
      const full = await resolveFile(root, f.path)
      if ((await fs.stat(full)).size > 512 * 1024) return
      const buf = await fs.readFile(full)
      if (buf.includes(0)) return
      content = buf.toString('utf8')
    } catch {
      return
    }
    const hits = []
    let count = 0
    content.split('\n').forEach((line, i) => {
      pattern.lastIndex = 0
      const match = pattern.exec(line)
      if (!match || !match[0]) return
      count++
      if (hits.length >= 5) return
      // Long lines are cut around the match so that it stays in view.
      const from = Math.max(0, match.index - 40)
      hits.push({
        line: i + 1,
        text: line.slice(from, from + 200),
        at: match.index - from,
        length: Math.min(match[0].length, 200),
      })
    })
    if (!count) return
    total += count
    files.push({ path: f.path, name: f.name, hits, more: count > hits.length })
  })
  return { files, total, capped }
}

// Only reads, so it takes no locks: status would otherwise hold the index for a moment to refresh it,
// and a commit made at that moment, by Claude or in a terminal, would fail.
async function git(cwd, ...args) {
  const { stdout } = await run(
    'git',
    ['--no-pager', '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
    { cwd, windowsHide: true, encoding: 'buffer', timeout: 12000, maxBuffer: pictureLimit },
  )
  return stdout
}
// What Git's two status letters mean for a reader: staged or not makes no difference here, because
// every change is shown against the last commit.
function kindOf(code) {
  if (code.includes('U') || code === 'AA' || code === 'DD') return 'conflict'
  if (code.includes('D')) return 'deleted'
  if (code === '??' || code[0] === 'A') return 'added'
  return code[0] === 'R' ? 'renamed' : 'modified'
}
async function changed(root) {
  const data = await git(
    root,
    'status',
    '--porcelain=v1',
    '-z',
    '--renames',
    '--untracked-files=all',
    '--',
    '.',
  )
  const prefix = (await git(root, 'rev-parse', '--show-prefix')).toString().trimEnd()
  const parts = data.toString().split('\0').filter(Boolean)
  const found = new Map()
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2)
    const full = parts[i].slice(3)
    // A renamed file's earlier path comes as a part of its own.
    const old = /[RC]/.test(code) ? parts[++i] : undefined
    // Added and deleted again: nothing is left to show against the last commit.
    if (!full.startsWith(prefix) || code === 'AD') continue
    const file = full.slice(prefix.length)
    let kind = kindOf(code)
    // Taken out of Git but still on disk, it is listed twice: once as deleted, once as untracked.
    if (found.has(file)) kind = 'modified'
    const from = old?.startsWith(prefix) ? old.slice(prefix.length) : undefined
    if (kind === 'renamed' && !from) kind = 'added'
    found.set(file, { path: file, kind, ...(from ? { from } : {}), untracked: code === '??' })
  }
  return [...found.values()].sort((a, b) => a.path.localeCompare(b.path))
}
// Git's name for a commit without files, to compare with in a repository that has no commit yet.
const nothing = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
// The files that differ from the last commit, each with how it changed and by how many lines. The
// counts are left out where there are none to give, as for a binary file.
export async function changes(root) {
  const list = await changed(root)
  const base = await git(root, 'rev-parse', '--verify', '--quiet', 'HEAD').then(
    () => 'HEAD',
    () => nothing,
  )
  const counts = new Map()
  // Counted file by file first. Only the files listed as renamed are counted against their old path:
  // Git may pair others by likeness here that it lists as one deleted and one new.
  const renamed = new Set(list.filter((f) => f.kind === 'renamed').map((f) => f.path))
  const count = async (renames, wanted) => {
    const stat = await git(
      root,
      ...['diff', '--numstat', '-z', renames, '--relative', '--no-ext-diff', '--no-textconv'],
      ...[base, '--', '.'],
    ).catch(() => '')
    const parts = stat.toString().split('\0')
    for (let i = 0; i < parts.length; i++) {
      const [added, removed, name] = parts[i].split('\t')
      if (removed === undefined) continue
      // For a renamed file the name is empty, and the old and the new one follow as parts.
      const file = name || parts[(i += 2)]
      if (added !== '-' && wanted(file))
        counts.set(file, { added: Number(added), removed: Number(removed) })
    }
  }
  await count('--no-renames', (file) => !renamed.has(file))
  if (renamed.size) await count('--find-renames', (file) => renamed.has(file))
  let left = 300
  return Promise.all(
    list.map(async ({ untracked, ...f }) => {
      if (untracked && !imageType(f.path) && !counts.has(f.path) && left-- > 0) {
        const text = await read(root, f.path).then(
          (v) => v.current.text,
          () => undefined,
        )
        if (text !== undefined)
          counts.set(f.path, {
            added: text ? text.replace(/\n$/, '').split('\n').length : 0,
            removed: 0,
          })
      }
      return { ...f, ...counts.get(f.path) }
    }),
  )
}
// The folder's checked-out branch; a detached HEAD reads as its short commit, and a folder outside any
// repository (or a machine without git) reads as null.
export async function branch(root) {
  try {
    const name = (await git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD')).toString().trim()
    if (name) return name
  } catch {}
  try {
    return (await git(root, 'rev-parse', '--short', 'HEAD')).toString().trim() || null
  } catch {
    return null
  }
}
function decode(buf, file) {
  const most = limitOf(file)
  if (buf.length > most) throw Error(t('文件超过 {size} MB，请在外部编辑器中查看', { size: most / mb }))
  const type = imageType(file)
  if (type) return { image: 'data:image/' + type + ';base64,' + buf.toString('base64') }
  if (buf.includes(0)) throw Error(t('暂不支持该二进制格式'))
  return { text: buf.toString('utf8') }
}
// What a file tool found and left, kept per call so that a turn's changes can be shown without git.
// The tool's own result carries the file as it was before the call; the file on disk right after
// the call is what it left. Returns 'created' or 'edited', or nothing when the earlier content is
// unknown (the SDK leaves it out for large files) or the file cannot be read.
export function keep(dir, root, id, result) {
  if (!result || typeof result !== 'object' || typeof result.filePath !== 'string') return
  const before = result.originalFile
  if (typeof before !== 'string' && result.type !== 'create') return
  if (typeof before === 'string' && Buffer.byteLength(before) > limit) return
  try {
    mkdirSync(dir, { recursive: true })
    copyFileSync(path.resolve(root, result.filePath), path.join(dir, id + '.after'))
    if (typeof before === 'string') writeFileSync(path.join(dir, id + '.before'), before)
    return typeof before === 'string' ? 'edited' : 'created'
  } catch {}
}
// A turn's change to one file pieced together from its tool calls' arguments, for turns whose copies
// were not kept: each replaced passage beside what replaced it, a marker line between passages. A
// Write stands as its whole content added, since what it overwrote is not known. Calls whose
// arguments are lost are counted, not shown.
export const gap = '⋯'
export function fragments(calls) {
  const before = [],
    after = []
  let missing = 0
  const piece = (s) => (typeof s !== 'string' || !s ? '' : s.endsWith('\n') ? s : s + '\n')
  const add = (a, b) => {
    before.push(piece(a))
    after.push(piece(b))
  }
  for (const { name, input } of calls) {
    if (!input || typeof input !== 'object') missing++
    else if (name === 'Write') add('', input.content)
    else if (name === 'Edit') add(input.old_string, input.new_string)
    else if (name === 'MultiEdit' && Array.isArray(input.edits))
      for (const e of input.edits) add(e?.old_string, e?.new_string)
    else missing++
  }
  if (!after.length) throw Error(t('这一轮的改动记录已不存在'))
  const join = (list) => list.join(gap + '\n')
  for (const text of [join(before), join(after)])
    if (Buffer.byteLength(text) > limit) throw Error(t('改动超过 2 MB，请在外部编辑器中查看'))
  return { previous: { text: join(before) }, current: { text: join(after) }, fragments: true, missing }
}
// A turn's change to one file: as the first call found it, and as the last call left it.
export async function versions(dir, first, last) {
  const load = async (name) => {
    try {
      return await fs.readFile(path.join(dir, name))
    } catch (err) {
      if (err.code === 'ENOENT') return undefined
      throw err
    }
  }
  const before = await load(first + '.before'),
    after = await load(last + '.after')
  if (!after) throw Error(t('这一轮的改动记录已不存在'))
  return {
    previous: before === undefined ? undefined : decode(before, last),
    current: decode(after, last),
  }
}
export async function read(root, file, diff = false) {
  let previous, current
  if (diff) {
    const entry = (await changed(root)).find((f) => f.path === file)
    if (!entry) throw Error(t('这个文件没有未提交的变更'))
    if (entry.kind !== 'added')
      try {
        previous = decode(await git(root, 'show', 'HEAD:./' + (entry.from ?? file)), file)
      } catch (err) {
        // In a conflict the file may be new on the other side only.
        if (entry.kind !== 'conflict') throw err
      }
  }
  try {
    const full = await resolveFile(root, file)
    const stat = await fs.stat(full)
    const most = limitOf(file)
    if (!stat.isFile() || stat.size > most)
      throw Error(t('仅支持预览 {size} MB 以内的文件', { size: most / mb }))
    current = decode(await fs.readFile(full), file)
  } catch (err) {
    if (!diff || err.code !== 'ENOENT') throw err
  }
  return { current, previous }
}
