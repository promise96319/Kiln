// Puts the packaged Kiln.app in a disk image beside a link to Applications, ready to download.
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const app = path.resolve('release', 'Kiln-' + process.arch, 'Kiln.app')
const image = path.resolve('release', `Kiln-${version}-${process.arch}.dmg`)
const folder = await mkdtemp(path.join(tmpdir(), 'kiln-dmg-'))
try {
  execFileSync('ditto', [app, path.join(folder, 'Kiln.app')])
  await symlink('/Applications', path.join(folder, 'Applications'))
  const create = ['create', '-volname', 'Kiln', '-srcfolder', folder, '-format', 'ULMO', '-ov', image]
  execFileSync('hdiutil', create, { stdio: ['ignore', 'ignore', 'inherit'] })
} finally {
  await rm(folder, { recursive: true, force: true })
}
console.log(image)
