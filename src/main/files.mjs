import fs from 'node:fs/promises'
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { t } from '../shared/i18n.mjs'

const run = promisify(execFile)
const limit = 2 * 1024 * 1024
const images = { '.png': 'png', '.jpeg': 'jpeg', '.jpg': 'jpeg', '.gif': 'gif', '.webp': 'webp' }
const ignore = new Set(['.git', 'node_modules', '.next', 'dist', '.venv', '__pycache__'])
export async function resolveFile(root, file) {
  if (typeof file !== 'string' || file.includes('\0') || file.includes(':') || path.isAbsolute(file))
    throw Error(t('请使用项目内的相对路径'))
  const full = await fs.realpath(path.resolve(root, file))
  // Both sides resolved: on macOS /var and /tmp are links to /private/..., so comparing a real
  // path with the root as given would put every file outside the project.
  const rel = path.relative(await fs.realpath(root), full)
  if (path.isAbsolute(rel) || rel.split(path.sep).some((p) => p === '..' || p.toLowerCase() === '.git'))
    throw Error(t('无法访问项目之外的路径或 Git 内部目录'))
  return full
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
// Files whose name the typed letters pick out. A run of letters beats scattered ones, and a match
// in the name beats one that needs the folders.
export async function search(root, term) {
  const want = term.toLowerCase().replace(/\s+/g, '')
  const spread = (text) => {
    let at = -1
    for (const letter of want) if ((at = text.indexOf(letter, at + 1)) < 0) return false
    return true
  }
  const found = []
  await walk(
    root,
    (f) => {
      const name = f.name.toLowerCase()
      const rank = name.startsWith(want)
        ? 0
        : name.includes(want)
          ? 1
          : f.path.toLowerCase().includes(want)
            ? 2
            : spread(name)
              ? 3
              : -1
      if (rank >= 0) found.push({ ...f, rank })
      return found.length < 2000
    },
    true,
  )
  return found
    .sort((a, b) => a.rank - b.rank || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, 100)
    .map(({ rank, ...f }) => f)
}
// Lines that contain the text, grouped by file. Stops early on a large project and says so.
export async function grep(root, text, { exact = false, word = false, regex = false } = {}) {
  if (typeof text !== 'string' || !text) return { files: [], total: 0, capped: false }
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
    if (images[path.extname(f.name).toLowerCase()]) return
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

async function git(cwd, ...args) {
  const { stdout } = await run(
    'git',
    ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
    { cwd, windowsHide: true, encoding: 'buffer', timeout: 12000, maxBuffer: limit },
  )
  return stdout
}
export async function changes(root) {
  const data = await git(
    root,
    'status',
    '--porcelain=v1',
    '-z',
    '--no-renames',
    '--untracked-files=all',
    '--',
    '.',
  )
  const prefix = (await git(root, 'rev-parse', '--show-prefix')).toString().trimEnd()
  return data
    .toString()
    .split('\0')
    .filter(Boolean)
    .filter((row) => row.slice(3).startsWith(prefix))
    .map((row) => ({ path: row.slice(3 + prefix.length), status: row.slice(0, 2).trim() }))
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
  if (buf.length > limit) throw Error(t('文件超过 2 MB，请在外部编辑器中查看'))
  const type = images[path.extname(file).toLowerCase()]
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
    const entry = (await changes(root)).find((f) => f.path === file)
    if (!entry) throw Error(t('变更已更新，请刷新列表'))
    if (!['??', 'A', 'AM', 'AD'].includes(entry.status))
      previous = decode(await git(root, 'show', 'HEAD:./' + file), file)
  }
  try {
    const full = await resolveFile(root, file)
    const stat = await fs.stat(full)
    if (!stat.isFile() || stat.size > limit) throw Error(t('仅支持预览 2 MB 以内的文件'))
    current = decode(await fs.readFile(full), file)
  } catch (err) {
    if (!diff || err.code !== 'ENOENT') throw err
  }
  return { current, previous }
}
