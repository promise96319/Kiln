// Reads and moves the sections of CHANGELOG.md. A version's section becomes the text of its GitHub release.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The text under one heading, up to the next version or the links at the end of the file.
export function section(text, name) {
  const heading = new RegExp(`^## \\[${escape(name)}\\].*$`, 'm').exec(text)
  if (!heading) throw Error(`CHANGELOG.md has no section for ${name}`)
  const rest = text.slice(heading.index + heading[0].length)
  const end = rest.search(/^(## \[|\[[^\]]+\]: )/m)
  return (end < 0 ? rest : rest.slice(0, end)).trim()
}

// Turns what is under Unreleased into a version, and leaves Unreleased empty for what comes next.
export function stamp(text, version, date) {
  if (!section(text, 'Unreleased')) throw Error('CHANGELOG.md has nothing under Unreleased')
  const link = /^\[Unreleased\]: (.+)\/compare\/(.+)\.\.\.HEAD$/m
  if (!link.test(text)) throw Error('CHANGELOG.md has no link for Unreleased')
  return text
    .replace(/^## \[Unreleased\]$/m, `## [Unreleased]\n\n## [${version}] - ${date}`)
    .replace(
      link,
      (_, repo) =>
        `[Unreleased]: ${repo}/compare/v${version}...HEAD\n[${version}]: ${repo}/releases/tag/v${version}`,
    )
}
