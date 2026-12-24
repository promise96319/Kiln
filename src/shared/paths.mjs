// The words in a line of terminal output that may name a file, with the line number that follows one as
// compilers, test runners and Python write it: a.ts:12:5, a.ts(12,5), File "a.py", line 12. Whether there
// is such a file is for the caller to find out; paths are in the order to try them.
export function filesIn(text) {
  const found = []
  for (const m of text.matchAll(/[^\s"'`<>|=]+/g)) {
    const lead = m[0].match(/^[([{,;]*/)[0].length
    const word = m[0].slice(lead)
    if (word.length > 500 || /^(?!file:)[a-z][\w+.-]*:\/\//i.test(word)) continue
    const parts = word.match(/^(.+?)(?::(\d+)(?::\d+)?|\((\d+)(?:,\d+)?\))?([)\]},;.!?:]*)$/)
    if (!parts) continue
    let [, file, line, inBrackets, tail] = parts
    if (!/[\\/.]/.test(file)) continue
    const start = m.index + lead
    const end = start + word.length - tail.length
    line ??= inBrackets ?? text.slice(end).match(/^["']?, line (\d+)/)?.[1]
    if (/^file:\/\//i.test(file)) {
      try {
        file = decodeURIComponent(file.slice(7))
      } catch {
        continue
      }
    }
    // git diff writes the two sides of a file as a/… and b/….
    const paths = /^[ab]\//.test(file) ? [file, file.slice(2)] : [file]
    found.push({ start, end, paths, ...(line ? { line: Number(line) } : {}) })
  }
  return found
}
