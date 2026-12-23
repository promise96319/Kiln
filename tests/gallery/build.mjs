// Every look a conversation can take, on one page made of the app's own components, to be judged by
// eye. Builds test-results/gallery/index.html, which opens straight from disk. The page is written
// here, not kept beside the source, where it would be blank: a browser cannot run gallery.tsx.
import { build } from 'vite'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(here, '../../test-results/gallery')
await build({
  configFile: false,
  root: here,
  base: './',
  logLevel: 'warn',
  build: {
    outDir: out,
    emptyOutDir: true,
    chunkSizeWarningLimit: 20000,
    rollupOptions: {
      input: path.join(here, 'gallery.tsx'),
      onwarn: (warning, warn) => warning.code === 'MODULE_LEVEL_DIRECTIVE' || warn(warning),
      // A page opened from disk may not load modules, so everything goes into one plain script.
      output: { format: 'iife', inlineDynamicImports: true, entryFileNames: 'assets/gallery.js' },
    },
  },
})
await writeFile(
  path.join(out, 'index.html'),
  `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Kiln 对话样式</title>
    <script defer src="./assets/gallery.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`,
)
console.log(path.join(out, 'index.html'))
