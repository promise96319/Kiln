// What the / menu lists, and where a / opens it.

/**
 * @typedef {{ name: string, description: string, argumentHint?: string, builtin?: boolean,
 *   aliasOf?: string, terminal?: boolean, skill?: boolean }} Command
 * @typedef {{ command: Command, aliases: string[], alias?: string }} Match
 */

// The / being typed at the cursor: where it stands, the letters after it, and whether text comes before
// it. Claude Code runs a command only at the start of a message; further on, the name is part of the text.
/** @returns {{ from: number, term: string, inline: boolean } | undefined} */
export function slashAt(/** @type {string} */ draft, /** @type {number} */ cursor) {
  const before = draft.slice(0, cursor)
  const term = before.match(/(?:^|[\s，。；：？！、（(])\/([^\s/]*)$/u)?.[1]
  if (term === undefined) return
  const from = cursor - term.length - 1
  return { from, term: term.toLowerCase(), inline: !!draft.slice(0, from).trim() }
}

// Commands and skills for the typed letters, best first: the whole name, its start, the start of a word
// in it, anywhere in it, then the same for its other names. Descriptions only count when no name matches.
// Equal ones go by how often they were used, then by name. With no letters, the five used most come first.
/** @returns {Match[]} */
export function findCommands(
  /** @type {Command[]} */ commands,
  /** @type {string} */ term,
  /** @type {Record<string, number>} */ uses = {},
) {
  const others = new Map()
  for (const c of commands)
    if (c.aliasOf) others.set(c.aliasOf, [...(others.get(c.aliasOf) ?? []), c.name])
  const rows = commands
    // Names that start with __ are Claude Code's own plumbing.
    .filter((c) => !c.aliasOf && !c.name.startsWith('__'))
    .map((command) => ({ command, aliases: others.get(command.name) ?? [] }))
    .sort((a, b) => a.command.name.localeCompare(b.command.name))
  const used = (/** @type {{ command: Command }} */ row) => uses[row.command.name] ?? 0
  if (!term) {
    const often = rows
      .filter(used)
      .sort((a, b) => used(b) - used(a))
      .slice(0, 5)
    return [...often, ...rows.filter((row) => !often.includes(row))]
  }
  const rank = (/** @type {string} */ name) => {
    const at = name.toLowerCase().indexOf(term)
    if (at < 0) return Infinity
    if (!at) return name.length === term.length ? 0 : 1
    return /[-_:]/.test(name[at - 1]) ? 2 : 3
  }
  const scored = rows.map((row) => {
    let score = rank(row.command.name)
    let alias
    for (const name of row.aliases) {
      // A whole alias counts like a whole name; a partial one comes after any name.
      const other = rank(name) && rank(name) + 3
      if (other < score) [score, alias] = [other, name]
    }
    return { ...row, alias, score }
  })
  const named = scored.filter((s) => s.score < Infinity)
  const found = named.length
    ? named
    : scored.filter((s) => (s.command.description ?? '').toLowerCase().includes(term))
  // Not the difference of the scores: two infinite ones have none.
  return found.sort((a, b) => (a.score === b.score ? used(b) - used(a) : a.score - b.score))
}

// The skills a message calls, by their own names.
/** @returns {string[]} */
export function skillsIn(/** @type {string} */ text, /** @type {Command[]} */ commands) {
  const names = [...text.matchAll(/(?:^|[\s，。；：？！、（(])\/([^\s/，。；：？！、）)]+)/gu)].map(
    (m) => m[1],
  )
  const called = commands
    .filter((c) => c.skill && names.includes(c.name))
    .map((c) => c.aliasOf ?? c.name)
  return [...new Set(called)]
}
