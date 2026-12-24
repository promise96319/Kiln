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

import { monacoTheme, type Palette } from './themes'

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
// Coloured HTML for a piece of code, or '' when the language is unknown. The HTML names colours by
// the theme in use, so it is made again when the theme changes.
export async function colorize(text: string, language: string, palette: Palette) {
  const name = language.toLowerCase()
  const id = names[name] ?? name
  if (!languages.getLanguages().some((l) => l.id === id)) return ''
  paint(palette)
  return editor.colorize(text.replace(/\n$/, ''), id, { tabSize: 2 })
}
