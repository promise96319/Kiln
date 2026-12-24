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

5. Open a pull request that says what changed, why, and how you checked it. Add screenshots for
   interface changes.

## Releasing

Maintainers release from an up-to-date `main` with no local changes:

```bash
npm run release -- minor   # or patch, or major
```

This sets the version, dates what is under **Unreleased** in the changelog, and pushes the commit with a
version tag. GitHub then tests and packages the Mac app and publishes it with those changes as its notes.
If that run fails, nothing is published.

## Code layout

See [docs/architecture.md](docs/architecture.md).

## Reporting security issues

Please do not open a public issue. See [SECURITY.md](SECURITY.md).
