// A project's HTML pages, shown live in the file panel. Each project has an address of its own,
// kiln-page://<id>/, so a page runs with its scripts, styles and pictures and keeps its own storage, but
// is a stranger to Kiln's window and to the pages of other projects.
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveFile } from './files.mjs'
import { t } from '../shared/i18n.mjs'

export const scheme = 'kiln-page'
export const isPage = (file) => /\.html?$/i.test(file)
// What a page is made of. Nothing else is served, so a page cannot read the project's other files.
const types = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
}
// Source that has to be built before a browser can run it: a page that asks for it is still a source file
// itself, and stays blank.
const unbuilt = /\.(tsx?|jsx|vue|svelte)$/i
// Pages may use the web, as in a browser. Scripts may not fetch the project's files as text, which no
// browser allows a page opened from disk either.
const policy = [
  "default-src 'self' http: https: data: blob: 'unsafe-inline' 'unsafe-eval'",
  'connect-src http: https: ws: wss: data: blob:',
].join('; ')
const changed = (file) =>
  fs.stat(file).then(
    (s) => s.mtimeMs,
    () => null,
  )

export class Pages {
  // By project id: its root, the folder of the page being shown, and the files that page has used, with
  // when each had last changed.
  sites = new Map()
  // The page's address, whether it has to be loaded (at first, when asked to, or because a file it uses
  // has changed since), and the source file it asked for that has to be built first.
  async open(root, file, force) {
    if (typeof file !== 'string' || !isPage(file)) throw Error(t('只能预览 HTML 文件'))
    await resolveFile(root, file)
    const id = createHash('sha256').update(root).digest('hex').slice(0, 32)
    let site = this.sites.get(id)
    if (!site) this.sites.set(id, (site = { root, used: new Map() }))
    site.dir = path.dirname(file)
    let stale = !!force
    for (const [full, time] of site.used) stale ||= (await changed(full)) !== time
    if (stale) {
      site.used.clear()
      site.source = undefined
    }
    const address = file.split(/[\\/]/).map(encodeURIComponent).join('/')
    return { url: scheme + '://' + id + '/' + address, stale, source: site.source }
  }
  // load: Electron's net.fetch, which also reads files, by part for video.
  async serve(request, load) {
    const missing = new Response(null, { status: 404 })
    const { host, pathname } = new URL(request.url)
    const site = this.sites.get(host)
    if (!site || request.method !== 'GET') return missing
    let file
    try {
      file = decodeURIComponent(pathname).slice(1)
    } catch {
      return missing
    }
    if (unbuilt.test(file)) site.source ??= path.basename(file)
    const type = types[path.extname(file).slice(1).toLowerCase()]
    if (!type || file.split('/').some((part) => part.startsWith('.'))) return missing
    // A built site names its files from its own top folder, which is seldom the project's.
    for (const name of [file, path.join(site.dir, file)]) {
      const full = await resolveFile(site.root, name).catch(() => {})
      // What is not there yet may come: that is a change as well.
      const at = full ?? path.resolve(site.root, name)
      site.used.set(at, await changed(at))
      // A link may lead to a file of another kind.
      if (!full || types[path.extname(full).slice(1).toLowerCase()] !== type) continue
      const found = await load(pathToFileURL(full).href, { headers: request.headers }).catch(() => {})
      if (!found) continue
      const headers = new Headers(found.headers)
      headers.set('content-type', type)
      headers.set('content-security-policy', policy)
      headers.set('cache-control', 'no-store')
      return new Response(found.body, { status: found.status, headers })
    }
    return missing
  }
}
