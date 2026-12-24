import { chmod, cp, readFile, writeFile, mkdir, rename, rm, readdir, utimes } from 'node:fs/promises'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const mac = process.platform === 'darwin'
if (process.platform !== 'win32' && !mac) throw Error('Please build on Windows or macOS')
const { name, main, version } = require('../package.json')
const release = path.resolve('release', 'Kiln-' + process.arch)
// npm ci leaves the Electron runtime out; loading the package downloads it if it is missing.
require('electron')
// The Electron runtime folder; on macOS require('electron') points inside Electron.app.
const runtime = path.join(path.dirname(require.resolve('electron')), 'dist')

// Windows: the Electron runtime files sit next to Kiln.exe and the app goes in resources/app.
// Runtime files that are already the right version are kept, so a running Kiln does not block
// the copy.
async function windows() {
  const dest = path.join(release, 'resources', 'app')
  await mkdir(dest, { recursive: true })
  const readVersion = (folder) => readFile(path.join(folder, 'version'), 'utf8').catch(() => null)
  const installed = await readVersion(release)
  const reuse = !!installed && installed === (await readVersion(runtime))
  for (const file of require('node:fs').readdirSync(runtime)) {
    if (file === 'resources') continue
    await cp(path.join(runtime, file), path.join(release, file === 'electron.exe' ? 'Kiln.exe' : file), {
      recursive: true,
      force: !reuse,
    })
  }
  await app(dest)
  return path.join(release, 'Kiln.exe')
}

// macOS: Electron.app renamed to Kiln.app, helpers included (Electron finds them by the app's
// name), then signed ad hoc, which Apple silicon needs to start it. It is built beside the old
// one and swapped in, so a running Kiln keeps working until it is restarted.
async function macos() {
  const target = path.join(release, 'Kiln.app')
  const build = path.join(release, 'Kiln.app.new')
  await rm(build, { recursive: true, force: true })
  await mkdir(release, { recursive: true })
  execFileSync('ditto', [path.join(runtime, 'Electron.app'), build])
  const contents = path.join(build, 'Contents')
  const id = 'local.ember.client'
  const plist = (file, values) => {
    for (const [key, value] of Object.entries(values))
      execFileSync('plutil', ['-replace', key, '-string', value, file])
  }
  const frameworks = path.join(contents, 'Frameworks')
  for (const helper of await readdir(frameworks)) {
    if (!helper.startsWith('Electron Helper')) continue
    const renamed = helper.replace('Electron', 'Kiln').replace(/\.app$/, '')
    const bundle = path.join(frameworks, helper)
    const original = helper.replace(/\.app$/, '')
    const kind = renamed.match(/\((.+)\)/)?.[1].toLowerCase()
    await rename(
      path.join(bundle, 'Contents', 'MacOS', original),
      path.join(bundle, 'Contents', 'MacOS', renamed),
    )
    plist(path.join(bundle, 'Contents', 'Info.plist'), {
      CFBundleExecutable: renamed,
      CFBundleName: renamed,
      CFBundleDisplayName: renamed,
      CFBundleIdentifier: id + '.helper' + (kind ? '.' + kind : ''),
    })
    await rename(bundle, path.join(frameworks, renamed + '.app'))
  }
  await rename(path.join(contents, 'MacOS', 'Electron'), path.join(contents, 'MacOS', 'Kiln'))
  plist(path.join(contents, 'Info.plist'), {
    CFBundleExecutable: 'Kiln',
    CFBundleName: 'Kiln',
    CFBundleDisplayName: 'Kiln',
    CFBundleIdentifier: id,
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
  })
  await rm(path.join(contents, 'Resources', 'default_app.asar'), { force: true })
  // Kiln's icon in place of Electron's; Info.plist already names electron.icns.
  await cp(
    path.resolve('assets', 'icon', 'kiln.icns'),
    path.join(contents, 'Resources', 'electron.icns'),
  )
  await app(path.join(contents, 'Resources', 'app'))
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', build])
  // By default an ad hoc signature is recognised by its hash, so macOS would forget the folder
  // access the user allowed after every build. Naming the identifier keeps it. Only the app itself
  // is signed again: the helpers have identifiers of their own.
  const requirement = `=designated => identifier "${id}"`
  execFileSync('codesign', ['--force', '--sign', '-', '--requirements', requirement, build])
  execFileSync('codesign', ['--verify', '--deep', '--strict', build])
  await rm(target, { recursive: true, force: true })
  await rename(build, target)
  // ditto keeps Electron.app's 1980 date; without a new one macOS can go on showing a cached icon.
  await utimes(target, new Date(), new Date())
  return target
}

// The app itself: the built interface, the main process and the Claude Agent SDK with the
// dependencies the lock file lists for it (only those installed for this platform exist).
async function app(dest) {
  await mkdir(dest, { recursive: true })
  // The file icons' licenses ask to go with every copy.
  await cp(path.join('src', 'renderer', 'icons', 'LICENSE.md'), path.join(dest, 'FILE-ICONS-LICENSE.md'))
  await writeFile(
    path.join(dest, 'package.json'),
    JSON.stringify({ name, main, version, type: 'module' }),
  )
  for (const name of ['src/main', 'src/shared', 'dist'])
    await cp(name, path.join(dest, name), { recursive: true })
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
  const visited = new Set()
  async function include(pkg, parent = '') {
    // The SDK's own copy of Claude Code: Kiln runs the one the user installed, and this one is 300 MB.
    if (pkg.startsWith('@anthropic-ai/claude-agent-sdk-')) return
    let key
    for (;;) {
      key = (parent ? parent + '/' : '') + 'node_modules/' + pkg
      if (lock.packages[key] || !parent) break
      parent = parent.split('/node_modules/').slice(0, -1).join('/node_modules/')
    }
    if (visited.has(key) || !existsSync(key)) return
    visited.add(key)
    const spec = lock.packages[key]
    await cp(key, path.join(dest, key), { recursive: true, verbatimSymlinks: true })
    for (const next of Object.keys({
      ...spec.dependencies,
      ...spec.peerDependencies,
      ...spec.optionalDependencies,
    }))
      await include(next, key)
  }
  await include('@anthropic-ai/claude-agent-sdk')
  // node-pty: what runs on this machine, without its sources and the builds for other systems.
  const pty = path.join('node_modules', 'node-pty')
  const build = path.join('prebuilds', process.platform + '-' + process.arch)
  if (!existsSync(path.join(pty, build))) throw Error('node-pty has no build for ' + build)
  for (const part of ['package.json', 'LICENSE', 'lib', build])
    await cp(path.join(pty, part), path.join(dest, pty, part), {
      recursive: true,
      filter: (file) => !/\.(pdb|map)$|\.test\.js$/.test(file),
    })
  // It is published with its helper not executable, and the signed app is better left unchanged later.
  if (mac) await chmod(path.join(dest, pty, build, 'spawn-helper'), 0o755)
}

console.log(mac ? await macos() : await windows())
