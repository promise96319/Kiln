// Rebuilds src/renderer/icons from the File Icons extension for VS Code (file-icons.file-icons):
//   node scripts/file-icons.mjs <unpacked extension folder>
// Each line of icons.json is one icon:
//   font | character | size in % | colour on dark | colour on light | extensions | file names | folders
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const from = path.join(process.argv[2], 'icons')
const to = path.join(import.meta.dirname, '..', 'src', 'renderer', 'icons')
const theme = JSON.parse(await readFile(path.join(from, 'file-icons-icon-theme.json'), 'utf8'))

// Files the extension leaves to VS Code's own detection of languages.
Object.assign(theme.fileNames, {
  dockerfile: '_docker_dark-blue',
  containerfile: '_docker_dark-blue',
  'docker-compose.yml': '_docker_dark-blue',
  'docker-compose.yaml': '_docker_dark-blue',
  'compose.yml': '_docker_dark-blue',
  'compose.yaml': '_docker_dark-blue',
  'cargo.lock': '_config-rust_medium-maroon',
  readme: '_book_medium-blue',
})
const icons = new Map()
for (const [part, list] of [theme.fileExtensions, theme.fileNames, theme.folderNames].entries()) {
  const lighter = [theme.light.fileExtensions, theme.light.fileNames, theme.light.folderNames][part]
  // Names are compared in lower case; where only the case differs, the lower-case entry decides.
  // The theme spells out patterns such as tsconfig.*.json with every sign there is; those are left out.
  const keys = new Set(
    Object.keys(list)
      .map((k) => k.toLowerCase())
      .filter((k) => /^[\w.@+~-]+$/.test(k)),
  )
  for (const key of [...keys].sort()) {
    const find = (all) => all[key] ?? all[Object.keys(all).find((k) => k.toLowerCase() === key)]
    const dark = theme.iconDefinitions[find(list)]
    const light = theme.iconDefinitions[find(lighter)] ?? dark
    const code = [
      ...dark.fontCharacter.replace(/^\\([0-9a-f]+)$/i, (_, c) => String.fromCodePoint(parseInt(c, 16))),
    ]
    const look = [
      dark.fontId,
      code[0].codePointAt(0).toString(16),
      parseInt(dark.fontSize ?? '100'),
      dark.fontColor ?? '',
      light.fontColor ?? '',
    ].join('|')
    if (!icons.has(look)) icons.set(look, [[], [], []])
    icons.get(look)[part].push(key)
  }
}
await writeFile(
  path.join(to, 'icons.json'),
  JSON.stringify(
    [...icons].map(([look, parts]) => [look, ...parts.map((keys) => keys.join('/'))].join('|')).sort(),
    null,
    2,
  ) + '\n',
)
for (const { src } of theme.fonts)
  await copyFile(path.join(from, src[0].path), path.join(to, src[0].path))
