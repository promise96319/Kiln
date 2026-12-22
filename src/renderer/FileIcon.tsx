import { useLook } from './theme'
import { basename } from './types'
import icons from './icons/icons.json'
import './icons/icons.css'

// A file's icon by its type, from the File Icons set (icons/LICENSE.md).
type Icon = { font: string; text: string; size: number; dark: string; light: string }
const [extensions, names, folders] = [0, 1, 2].map(() => new Map<string, Icon>())
for (const line of icons) {
  const [font, code, size, dark, light, ...lists] = line.split('|')
  const icon = { font, text: String.fromCodePoint(parseInt(code, 16)), size: +size, dark, light }
  lists.forEach((keys, i) => {
    for (const key of keys ? keys.split('/') : []) [extensions, names, folders][i].set(key, icon)
  })
}
const plain = (code: number): Icon => ({
  font: 'octicons',
  text: String.fromCodePoint(code),
  size: 114,
  dark: '',
  light: '',
})
const file = plain(0xf011)
const dir = plain(0xf016)
// As in VS Code: the whole name first, then the longest extension that is known.
function iconOf(path: string, isDir: boolean) {
  const name = basename(path).toLowerCase()
  if (isDir) return folders.get(name) ?? dir
  const exact = names.get(/^\.env\./.test(name) ? '.env' : name)
  if (exact) return exact
  for (let at = name.indexOf('.'); at >= 0; at = name.indexOf('.', at + 1)) {
    const icon = extensions.get(name.slice(at + 1))
    if (icon) return icon
  }
  return file
}
export function FileIcon({ path, dir = false }: { path: string; dir?: boolean }) {
  const { palette } = useLook()
  const icon = iconOf(path, dir)
  return (
    <span
      className="fileIcon"
      aria-hidden
      style={{
        fontFamily: 'icons-' + icon.font,
        fontSize: (14 * icon.size) / 100,
        color: icon[palette.mode] || undefined,
      }}
    >
      {icon.text}
    </span>
  )
}
