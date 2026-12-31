// How the interface tests start Kiln: from the sources, or as the packaged app named in KILN_TEST_APP.
import { createRequire } from 'node:module'
import path from 'node:path'

const packaged = process.env.KILN_TEST_APP
export const launchOptions = (profile, env) => ({
  executablePath: packaged ? path.resolve(packaged) : undefined,
  args: ['--user-data-dir=' + profile, ...(packaged ? [] : ['.'])],
  env: {
    ...process.env,
    // Out of the way of whoever is at the computer. KILN_TEST_UNSEEN= shows the window.
    KILN_TEST_UNSEEN: process.env.KILN_TEST_UNSEEN ?? '1',
    ...env,
    // The packaged app has no Claude Code of its own, so the tests lend it the SDK's.
    KILN_TEST_CLI: createRequire(import.meta.url).resolve(
      `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude${process.platform === 'win32' ? '.exe' : ''}`,
    ),
  },
  timeout: 22000,
})
