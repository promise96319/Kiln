// What a terminal's output reads like as text: colours gone, and what a program wrote over (a progress
// bar, the line being typed) shown as it ended up. For lines, not for programs that fill the screen.
export function plain(data) {
  const lines = [[]]
  let col = 0
  // eslint-disable-next-line no-control-regex
  const parts =
    /\x1b\[([0-9;?]*)([ -/]*[@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[PX^_][^\x1b]*\x1b\\|\x1b[ -/]*[0-~]|[\s\S]/gu
  for (const [part, given, kind] of data.matchAll(parts)) {
    const line = lines.at(-1)
    const n = Number(given) || 1
    if (part === '\n') {
      lines.push([])
      col = 0
    } else if (part === '\r') col = 0
    else if (part === '\b') col = Math.max(0, col - 1)
    else if (part === '\t') {
      for (line[col++] = ' '; col % 8;) line[col++] = ' '
    } else if (kind === 'C') col += n
    else if (kind === 'D') col = Math.max(0, col - n)
    else if (kind === 'G') col = n - 1
    else if (kind === 'K' && given === '2') line.length = 0
    else if (kind === 'K' && !Number(given)) line.length = Math.min(line.length, col)
    else if (kind === 'P') line.splice(col, n)
    else if (kind === 'J' && /[23]/.test(given)) {
      lines.splice(0, lines.length, [])
      col = 0
    } else if (!part.startsWith('\x1b') && part >= ' ' && part !== '\x7f') line[col++] = part
  }
  return lines
    .map((line) =>
      Array.from(line, (c) => c ?? ' ')
        .join('')
        .trimEnd(),
    )
    .join('\n')
}
