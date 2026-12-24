// What can be typed to pick out files, wherever Kiln lists them:
//   main             the path has it, or the name has its letters in order
//   *.ts  src/**     patterns: * within a name, ** across folders, ? one letter, [ab] and {a,b} a choice
//   !test  !*.md     leave these out
// A space asks for both, a comma for either: "src/** *.ts, docs !old".

// i18n: zh, the comma and the mark that a Chinese keyboard types
const gap = /[\s,，]/
const not = /^[!！]/

// The alternatives between commas, each a list of words. A comma inside braces belongs to the pattern.
/** @returns {string[][]} */
function parts(term) {
  /** @type {string[][]} */
  const found = [[]]
  let word = ''
  let depth = 0
  const end = (letter) => {
    if (word) found.at(-1).push(word)
    word = ''
    if (letter && !/\s/.test(letter)) found.push([])
  }
  for (const [i, letter] of [...term].entries()) {
    // Braces still being typed do not swallow the rest.
    if (letter === '{' && [...term].indexOf('}', i) > 0) depth++
    if (letter === '}' && depth) depth--
    if (!depth && gap.test(letter)) end(letter)
    else word += letter
  }
  end()
  return found
}
const isPattern = (word) => /[*?]|\[.+\]|\{.*\}|^\.\//.test(word)

// As in VS Code's search: a pattern may start at any folder, unless "./" ties it to the top one, and one
// that names a folder takes all that is in it.
function pattern(word) {
  const top = word.startsWith('./')
  let source = ''
  let rest = top ? word.slice(2) : word.replace(/^\//, '')
  let open = 0
  while (rest) {
    const [piece] = rest.match(/^(?:\*\*\/|\*+|\[[^\]/]+\]|[^])/)
    rest = rest.slice(piece.length)
    if (piece === '**/') source += '(?:.*/)?'
    else if (piece === '*') source += '[^/]*'
    else if (/^\*\*/.test(piece)) source += '.*'
    else if (piece === '?') source += '[^/]'
    else if (/^\[.+\]$/.test(piece))
      source +=
        '[' +
        piece
          .slice(1, -1)
          .replace(/^!/, '^')
          .replace(/[\\[\]]/g, '\\$&') +
        ']'
    else if (piece === '{' && rest.includes('}')) {
      open++
      source += '(?:'
    } else if (piece === '}' && open) {
      open--
      source += ')'
    } else if (piece === ',' && open) source += '|'
    else source += piece.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  }
  try {
    return new RegExp((top ? '^' : '(?:^|/)') + source + ')'.repeat(open) + '(?:/|$)', 'i')
  } catch {
    // Such as [z-a]: there is nothing it could match.
    return /^\b$/
  }
}

const spread = (name, word) => {
  let at = -1
  return [...word].every((letter) => (at = name.indexOf(letter, at + 1)) >= 0)
}
// Tells whether a path is one of those asked for.
export function matcher(term) {
  const has = (word) => {
    if (isPattern(word)) {
      const made = pattern(word)
      return (path) => made.test(path)
    }
    const text = word.toLowerCase()
    return (path) => path.toLowerCase().includes(text)
  }
  const wanted = []
  const unwanted = []
  for (const words of parts(term)) {
    const all = []
    for (const word of words)
      if (not.test(word)) {
        // A lone "!" is only the start of a word.
        if (word.length > 1) unwanted.push(has(word.slice(1)))
      } else {
        const inPath = has(word)
        const loose = !isPattern(word) && word.toLowerCase()
        all.push((path) => inPath(path) || (loose && spread(path.toLowerCase().split('/').pop(), loose)))
      }
    if (all.length) wanted.push(all)
  }
  return (path) =>
    (!wanted.length || wanted.some((all) => all.every((is) => is(path)))) &&
    !unwanted.some((is) => is(path))
}
// Whether it says more than one plain word does.
export const isComplex = (term) =>
  gap.test(term.trim()) || not.test(term.trim()) || isPattern(term.trim())
// The plain words asked for, to mark in what was found.
export const plainWords = (term) =>
  parts(term)
    .flat()
    .filter((word) => !not.test(word) && !isPattern(word))

// Tests with what they need, and files a program wrote: seldom what a review is about. Told by common
// names alone, and only by those that say so clearly, as a file hidden by mistake goes unread. "build"
// and "vendor", for one, often hold files written by hand.
const sideFolder =
  /(^|\/)(tests?|__tests__|__mocks__|__snapshots__|__fixtures__|fixtures|testdata|specs?|e2e|dist|node_modules|coverage|\.next|generated|__generated__)\//i
const sideName = [
  /[._-](test|tests|spec)\.[^/]+$/i,
  /(^|\/)(test_[^/]+|conftest)\.py$/i,
  /[a-z\d](Tests?|Spec)\.(java|kt|cs|scala|swift|php|groovy)$/,
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb|go\.sum|packages\.lock\.json|gradle\.lockfile|Package\.resolved)$/i,
  /\.(lock|snap|map|min\.js|min\.css|pb\.go|g\.dart|(gen|generated)\.[^./]+)$/i,
  /_pb2(_grpc)?\.pyi?$/i,
]
export const isSide = (path) => sideFolder.test(path) || sideName.some((name) => name.test(path))
