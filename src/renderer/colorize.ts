// Monaco and the languages it colours, shared by the file panel and the code blocks in the
// conversation. The conversation loads this module only when a code block needs it.
import { editor, languages } from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/html/html.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/css/css.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/rust/rust.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/shell/shell.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/powershell/powershell.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/xml/xml.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/csharp/csharp.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/bat/bat.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/swift/swift.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/kotlin/kotlin.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/ruby/ruby.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/php/php.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/ini/ini.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/dockerfile/dockerfile.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/scss/scss.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/less/less.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/graphql/graphql.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/lua/lua.contribution.js'

import { monacoTheme, paper, type Palette } from './themes'

export { editor }
// Puts Monaco in the palette's colours and gives the theme's name. Monaco has one theme for the whole
// page, so the file panel and the code blocks change together.
const defined = new Set<string>()
export function paint(p: Palette) {
  if (!defined.has(p.monaco)) editor.defineTheme(p.monaco, monacoTheme(p))
  defined.add(p.monaco)
  editor.setTheme(p.monaco)
  return p.monaco
}
// Fence names that are not Monaco's own language ids. JSON has no basic colouring of its own;
// JavaScript's reads the same.
const names: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'javascript',
  jsonc: 'javascript',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  console: 'shell',
  ps1: 'powershell',
  pwsh: 'powershell',
  ps: 'powershell',
  rs: 'rust',
  golang: 'go',
  yml: 'yaml',
  md: 'markdown',
  htm: 'html',
  vue: 'html',
  svg: 'xml',
  cs: 'csharp',
  c: 'cpp',
  h: 'cpp',
  hpp: 'cpp',
  cmd: 'bat',
  kt: 'kotlin',
  rb: 'ruby',
  toml: 'ini',
  docker: 'dockerfile',
  gql: 'graphql',
}
// The colour of a kind of token, such as string.escape.js: that of the longest name in the theme that it
// starts with.
const inks = new Map(monacoTheme(paper).rules.map((r) => [r.token, r.foreground]))
function ink(type: string): string {
  const found = inks.get(type)
  return found || !type ? '#' + found : ink(type.slice(0, Math.max(0, type.lastIndexOf('.'))))
}
const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// Code on paper has its colours written into it: Monaco's own are the window's, which may be dark.
function written(text: string, id: string) {
  const lines = text.split('\n')
  return editor
    .tokenize(text, id)
    .map((tokens, i) =>
      tokens
        .map((token, n) => {
          const part = lines[i].slice(token.offset, tokens[n + 1]?.offset)
          return `<span style="color:${ink(token.type)}">${escaped(part)}</span>`
        })
        .join(''),
    )
    .join('<br/>')
}
// Coloured HTML for a piece of code, or '' when the language is unknown. The HTML names colours by
// the theme in use, so it is made again when the theme changes.
export async function colorize(text: string, language: string, palette: Palette) {
  const name = language.toLowerCase()
  const id = names[name] ?? name
  if (!languages.getLanguages().some((l) => l.id === id)) return ''
  const code = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (palette === paper) {
    await editor.colorize('', id, {}) // the language is loaded with this
    return written(code, id)
  }
  paint(palette)
  return editor.colorize(code, id, { tabSize: 2 })
}
