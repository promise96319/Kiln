# Contributing to Kiln

Thanks for taking the time to help. Bug reports, ideas and pull requests are all welcome.

## Before you start

- For anything larger than a small fix, please open an issue first so we can agree on the approach.
- Kiln stays a client for the local Claude Code. Changes that need an API key or route requests to
  other services are out of scope for now.

## Setting up

You need Node.js 22.12 or later, npm, and Claude Code installed and signed in.

```bash
npm ci
npm run dev
```

## Making a change

1. Create a branch from `main`.
2. Keep the change focused. Match the surrounding style, and explain *why* in code comments, not
   *what*.
3. Interface text is written in Chinese inside `t()`. Add the English for any new text to
   `src/shared/locales/` and run `npm run i18n:check`.
4. Run the checks:

   ```bash
   npm run typecheck
   npm test
   npm run i18n:check
   npm run format:check
   npm run test:ui     # for interface changes
   ```

   After changing what Kiln's own tools tell Claude (`src/main/tools.mjs`), also run `node tests/tools-eval.mjs`. It gives
   real Claude everyday requests and checks which tools it picks, so it needs a signed-in Claude Code and uses some of
   its allowance.

5. Open a pull request that says what changed, why, and how you checked it. Add screenshots for
   interface changes.

## Releasing

Merging to `main` releases nothing. When enough has gathered there, a maintainer runs this on a Mac with
Apple silicon, signed in to the [GitHub CLI](https://cli.github.com):

```bash
npm run release -- minor             # or patch, or major
npm run release -- minor --dry-run   # everything but publishing; the disk image is left in release/
```

It takes a fresh clone of `main`, sets the version, dates what is under **Unreleased** in the changelog, then
checks, packages and tests the app. Kiln windows open by themselves while it does. Only if all of it passes
does it push the version tag and publish the disk image, with those changes as its notes. Local changes are
neither needed nor touched.

## Code layout

See [docs/architecture.md](docs/architecture.md).

## Reporting security issues

Please do not open a public issue. See [SECURITY.md](SECURITY.md).
