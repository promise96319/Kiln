// The user's own instructions for Claude, such as how a server is reached or how GitLab is used: one
// Markdown file each, in one folder, written once and picked by the projects that need them. The file's
// name is the instruction's. Claude is given those picked with every message (Runner.instructions).
import fs from 'node:fs/promises'
import path from 'node:path'
import { t } from '../shared/i18n.mjs'

// Two names that differ only in case are the same file on macOS and Windows.
const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
function valid(name) {
  const clean = String(name ?? '')
    .normalize('NFC')
    .trim()
  if (!clean) throw Error(t('请填写指令名称'))
  // eslint-disable-next-line no-control-regex
  if (/[\\/:*?"<>|\x00-\x1f]/.test(clean) || /^\.|\.$/.test(clean) || clean.length > 80)
    throw Error(t('指令名称不能超过 80 个字，不能以点开头或结尾，也不能包含 \\ / : * ? " < > |'))
  return clean
}

export class Instructions {
  // folder: where the files are. store: keeps which are picked: { all: [name], projects: { root: [name] } },
  // root being '' for conversations outside any project.
  constructor(folder, store) {
    this.folder = folder
    this.store = store
  }
  file(name) {
    return path.join(this.folder, name + '.md')
  }
  get picked() {
    return { all: [], projects: {}, ...this.store.get('instructions') }
  }
  // Every instruction, by name, with where it is used.
  async list() {
    const files = await fs.readdir(this.folder).catch((e) => {
      if (e.code === 'ENOENT') return []
      throw e
    })
    const { all, projects } = this.picked
    const list = await Promise.all(
      files
        .filter((file) => /^[^.].*\.md$/i.test(file))
        .map(async (file) => {
          const full = path.join(this.folder, file)
          const text = await fs.readFile(full, 'utf8').catch(() => undefined)
          const name = file.slice(0, -3).normalize('NFC')
          return (
            text !== undefined && {
              name,
              path: full,
              text,
              all: all.some((n) => same(n, name)),
              projects: Object.keys(projects).filter((root) =>
                projects[root].some((n) => same(n, name)),
              ),
            }
          )
        }),
    )
    return list.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name))
  }
  async find(name) {
    const found = (await this.list()).find((i) => same(i.name, name))
    if (!found) throw Error(t('这份指令已不存在'))
    return found
  }
  // Without a name an empty one to write in, under a name not taken yet.
  async create(wanted, text = '') {
    const list = await this.list()
    const taken = (name) => list.some((i) => same(i.name, name))
    const base = wanted === undefined ? t('新指令') : valid(wanted)
    let name = base
    if (wanted === undefined) for (let n = 2; taken(name); n++) name = base + ' ' + n
    else if (taken(name)) throw Error(t('已有同名的指令'))
    await fs.mkdir(this.folder, { recursive: true })
    await fs.writeFile(this.file(name), String(text), { flag: 'wx' })
    return this.find(name)
  }
  // base: the text the change was made to. What someone else, such as Claude, wrote since is not lost.
  async write(name, text, base) {
    const found = await this.find(name)
    if (found.text !== base && found.text !== text) throw Error(t('这份指令已在别处改过'))
    await fs.writeFile(found.path, String(text))
    return this.find(name)
  }
  async rename(name, wanted) {
    const next = valid(wanted)
    const found = await this.find(name)
    if (next === found.name) return found
    if (!same(next, name) && (await this.list()).some((i) => same(i.name, next)))
      throw Error(t('已有同名的指令'))
    await fs.rename(found.path, this.file(next))
    this.change((names) => names.map((n) => (same(n, name) ? next : n)))
    return this.find(next)
  }
  // discard(file): puts it in the Trash.
  async remove(name, discard) {
    await discard((await this.find(name)).path)
    this.change((names) => names.filter((n) => !same(n, name)))
  }
  // Every list of picked names, made anew.
  change(fn) {
    const { all, projects } = this.picked
    this.store.set('instructions', {
      all: fn(all),
      projects: Object.fromEntries(
        Object.entries(projects)
          .map(([root, names]) => [root, fn(names)])
          .filter(([, names]) => names.length),
      ),
    })
  }
  // Picks one, or no longer, for a project; without a root for every one there is and will be.
  async use(name, root, on) {
    const found = await this.find(name)
    const picked = this.picked
    const names = ((root === undefined ? picked.all : picked.projects[root]) ?? []).filter(
      (n) => !same(n, name),
    )
    if (on) names.push(found.name)
    if (root === undefined) picked.all = names
    else picked.projects = { ...picked.projects, [root]: names }
    this.store.set('instructions', picked)
    this.change((n) => n) // Leaves no project with an empty list.
  }
  // What Claude is given in a project. Where each is kept is said too, so that Claude can change it when
  // the user asks for that.
  async text(root) {
    return (await this.list())
      .filter((i) => (i.all || i.projects.includes(root)) && i.text.trim())
      .map((i) => `Contents of ${i.path} (the user's own instructions):\n\n${i.text.trim()}`)
      .join('\n\n')
  }
}
