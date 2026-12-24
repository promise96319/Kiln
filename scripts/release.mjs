// Starts a release: npm run release -- patch|minor|major
// It sets the version, dates the changelog, then commits, tags and pushes to main. The tag makes
// GitHub build the app and publish it (.github/workflows/release.yml).
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { stamp } from './changelog.mjs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
function stop(message) {
  console.error(message)
  process.exit(1)
}

const kind = process.argv[2]
if (!['patch', 'minor', 'major'].includes(kind)) stop('Usage: npm run release -- patch|minor|major')
// Only what is on GitHub's main is released, so the tag never points at work nobody has seen.
if (git('branch', '--show-current') !== 'main') stop('Switch to main first.')
if (git('status', '--porcelain')) stop('Commit or put aside your changes first.')
git('fetch', '--quiet', '--tags', 'origin', 'main')
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main'))
  stop('main differs from GitHub. Pull or push first.')

const [major, minor, patch] = JSON.parse(await readFile('package.json', 'utf8'))
  .version.split('.')
  .map(Number)
const version = {
  major: [major + 1, 0, 0],
  minor: [major, minor + 1, 0],
  patch: [major, minor, patch + 1],
}[kind].join('.')
const today = new Date().toLocaleDateString('sv')
const changelog = stamp(await readFile('CHANGELOG.md', 'utf8'), version, today)

execFileSync('npm', ['version', version, '--no-git-tag-version'], { stdio: 'ignore' })
await writeFile('CHANGELOG.md', changelog)
git('commit', '--quiet', '-m', `Release ${version}`, 'package.json', 'package-lock.json', 'CHANGELOG.md')
git('tag', '-a', `v${version}`, '-m', `Kiln ${version}`)
git('push', '--quiet', '--atomic', 'origin', 'main', `v${version}`)
console.log(`Kiln ${version} is on its way: https://github.com/promise96319/Kiln/actions`)
