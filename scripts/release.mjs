// Makes a release on this Mac: npm run release -- patch|minor|major
// A fresh clone of main gets the new version, is checked, packaged and tested as a new user would get
// it, and only then is it tagged, pushed and published. Until that point nothing leaves this Mac. The
// clone also keeps the work in this folder, and a Kiln running from release/, out of it.
// With --dry-run it stops before publishing and leaves the disk image in release/.
import { execFileSync, spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { section, stamp } from './changelog.mjs'

const [kind, dry] = process.argv.slice(2)
if (!['patch', 'minor', 'major'].includes(kind) || (dry && dry !== '--dry-run')) {
  console.error('Usage: npm run release -- patch|minor|major [--dry-run]')
  process.exit(1)
}
if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('Release from a Mac with Apple silicon')

const read = (program, args, options) =>
  execFileSync(program, args, { ...options, encoding: 'utf8' }).trim()
const origin = read('git', ['remote', 'get-url', 'origin'])
const tmp = await mkdtemp(path.join(tmpdir(), 'kiln-release-'))
const folder = path.join(tmp, 'kiln')
const file = (...parts) => path.join(folder, ...parts)

// One step in the clone. Its output is only shown when it fails.
function run(command, env) {
  const started = Date.now()
  const [program, ...args] = command.split(' ')
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: folder, env: { ...process.env, ...env } })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += data))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code) return reject(Error(`${command} failed\n${output.slice(-4000)}`))
      console.log(`✓ ${command} (${Math.round((Date.now() - started) / 1000)}s)`)
      resolve()
    })
  })
}
// Steps side by side. All are waited for, so that none still runs when the clone is removed.
async function together(...steps) {
  const failed = (await Promise.allSettled(steps)).find((step) => step.reason)
  if (failed) throw failed.reason
}

try {
  // Fails before the long part if GitHub would refuse the release at the end.
  if (!dry) execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' })
  execFileSync('git', ['clone', '--quiet', '--branch', 'main', origin, folder])
  const git = (...args) => read('git', ['-C', folder, ...args])
  // The author set for this folder, which a clone does not take along.
  for (const key of ['user.name', 'user.email']) git('config', key, read('git', ['config', key]))

  const [major, minor, patch] = JSON.parse(await readFile(file('package.json'), 'utf8'))
    .version.split('.')
    .map(Number)
  const version = {
    major: [major + 1, 0, 0],
    minor: [major, minor + 1, 0],
    patch: [major, minor, patch + 1],
  }[kind].join('.')
  const today = new Date().toLocaleDateString('sv')
  const changelog = stamp(await readFile(file('CHANGELOG.md'), 'utf8'), version, today)
  await writeFile(file('CHANGELOG.md'), changelog)
  console.log(`Kiln ${version}, from ${git('log', '-1', '--format=%h %s')}`)

  await run(`npm version ${version} --no-git-tag-version`)
  await run('npm ci')
  await together(
    run('npm run format:check'),
    run('npm run i18n:check'),
    run('npm test'),
    run('npm run package'),
  )
  const app = { KILN_TEST_APP: 'release/Kiln-arm64/Kiln.app/Contents/MacOS/Kiln' }
  await together(
    run('npm run dmg'),
    run('node tests/frame.mjs', app),
    run('node tests/terminal.mjs', app),
    run('node tests/schedule.mjs', app),
  )

  const name = `Kiln-${version}-arm64.dmg`
  if (dry) {
    await mkdir('release', { recursive: true })
    await copyFile(file('release', name), path.join('release', name))
    console.log(`Nothing was published. ${path.resolve('release', name)}`)
  } else {
    const tag = 'v' + version
    const notes = path.join(tmp, 'notes.md')
    const intro = await readFile(file('.github', 'release-notes.md'), 'utf8')
    await writeFile(notes, intro + section(changelog, version))
    git(
      'commit',
      '--quiet',
      '-m',
      `Release ${version}`,
      'package.json',
      'package-lock.json',
      'CHANGELOG.md',
    )
    git('tag', '-a', tag, '-m', `Kiln ${version}`)
    // Refused if main has moved on meanwhile: what is released is always what was tested.
    git('push', '--quiet', '--atomic', 'origin', 'main', tag)
    const publish = ['release', 'create', tag, file('release', name), '--verify-tag']
    console.log(
      read('gh', [...publish, '--title', `Kiln ${version}`, '--notes-file', notes], { cwd: folder }),
    )
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await rm(tmp, { recursive: true, force: true })
}
