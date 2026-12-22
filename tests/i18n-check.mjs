// Checks the interface texts against the English dictionary (src/shared/i18n.mjs):
// - every t('…') has an English entry whose placeholders match;
// - no Chinese text is left outside t(), unless it is marked as meant for Claude or as input parsing:
//   a comment containing `i18n: zh` on the statement, property or element that holds it.
// Run alone with file paths to check only those: node tests/i18n-check.mjs src/Cards.tsx
import ts from 'typescript'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import en from '../src/shared/locales/en.mjs'

const cjk = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/
export function sources() {
  const list = (dir, ext) =>
    readdirSync(dir)
      .filter((f) => ext.test(f) && !f.endsWith('.d.ts'))
      .map((f) => path.join(dir, f))
  return [
    ...list('src/renderer', /\.(tsx?)$/),
    ...list('src/main', /\.(mjs|cjs)$/),
    ...list('src/shared', /\.(mjs|cjs)$/),
  ].filter((f) => !f.includes('locales') && !f.endsWith('i18n.mjs') && !f.endsWith('package.mjs'))
}
function marked(node, text) {
  for (let n = node; n; n = n.parent) {
    const ranges = [
      ...(ts.getLeadingCommentRanges(text, n.getFullStart()) ?? []),
      ...(ts.getTrailingCommentRanges(text, n.getEnd()) ?? []),
    ]
    if (ranges.some((r) => text.slice(r.pos, r.end).includes('i18n: zh'))) return true
    // JSX comments: {/* i18n: zh */} just before the element
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const before = text.slice(Math.max(0, n.getStart() - 200), n.getStart())
      if (/\{\/\*[^}]*i18n: zh[^}]*\*\/\}\s*$/.test(before)) return true
    }
  }
  return false
}
export function check(files) {
  const keys = new Set()
  const problems = []
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const kind = file.endsWith('.tsx')
      ? ts.ScriptKind.TSX
      : file.endsWith('.ts')
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
    const at = (n) => file + ':' + (source.getLineAndCharacterOfPosition(n.getStart()).line + 1)
    const visit = (n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 't' &&
        n.arguments[0] &&
        (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))
      ) {
        const key = n.arguments[0].text
        keys.add(key)
        const entry = en[key]
        if (entry === undefined) problems.push(at(n) + '  no English for ' + JSON.stringify(key))
        else if (typeof entry === 'string') {
          const want = [...key.matchAll(/\{(\w+)\}/g)]
            .map((m) => m[1])
            .sort()
            .join()
          const have = [...entry.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
          if ([...new Set(have)].join() !== [...new Set(want.split(',').filter(Boolean))].join())
            problems.push(
              at(n) + '  placeholders differ: ' + JSON.stringify(key) + ' → ' + JSON.stringify(entry),
            )
        }
        n.arguments.slice(1).forEach(visit)
        return
      }
      const literal =
        ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)
          ? n.text
          : ts.isTemplateExpression(n)
            ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join('')
            : null
      if (literal !== null && cjk.test(literal) && !marked(n, text))
        problems.push(at(n) + '  untranslated ' + JSON.stringify(literal.trim().slice(0, 60)))
      if (ts.isTemplateExpression(n)) n.templateSpans.forEach((s) => visit(s.expression))
      else ts.forEachChild(n, visit)
    }
    visit(source)
  }
  return { keys, problems }
}
if (process.argv[1] && import.meta.url === 'file://' + path.resolve(process.argv[1])) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : sources()
  const { problems } = check(files)
  for (const p of problems) console.log(p)
  console.log(problems.length + ' problem(s) in ' + files.length + ' file(s)')
  process.exitCode = problems.length ? 1 : 0
}
