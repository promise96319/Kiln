// File half of "undo rewind". The SDK can only move files back to a checkpoint, so the state
// a rewind is about to overwrite is copied aside first and written back on undo.
import path from 'node:path'
import { t } from '../shared/i18n.mjs'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'

const inside = (root, file) => {
  const full = path.resolve(root, file)
  const rel = path.relative(path.resolve(root), full)
  // Files outside the project keep their absolute path; both forms resolve the same way later.
  return { full, name: rel.startsWith('..') || path.isAbsolute(rel) ? full : rel }
}
const print = (full) => {
  try {
    return statSync(full).isFile() ? createHash('sha1').update(readFileSync(full)).digest('hex') : null
  } catch {
    return null
  }
}
// Copies what is on disk now. A file that does not exist is recorded as absent, so undo removes it again.
export function snapshot(root, files, dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return files.map((file, i) => {
    const { full, name } = inside(root, file)
    const saved = print(full) !== null
    if (saved) copyFileSync(full, path.join(dir, String(i)))
    return { path: name, saved }
  })
}
// Records what the rewind left behind, to notice edits made between the rewind and its undo.
export function seal(root, records) {
  for (const r of records) r.after = print(inside(root, r.path).full)
}
export function edited(root, records) {
  return records.filter((r) => print(inside(root, r.path).full) !== r.after).map((r) => r.path)
}
export function putBack(root, records, dir) {
  records.forEach((r, i) => {
    const { full } = inside(root, r.path)
    if (!r.saved) return rmSync(full, { force: true })
    if (!existsSync(path.join(dir, String(i)))) throw Error(t('备份已丢失：{file}', { file: r.path }))
    mkdirSync(path.dirname(full), { recursive: true })
    copyFileSync(path.join(dir, String(i)), full)
  })
}
