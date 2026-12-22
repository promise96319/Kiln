# Security policy

Kiln runs Claude Code on your computer with access to the projects you open, so security reports
matter to us.

## Reporting a vulnerability

Please report it privately through
[GitHub's security advisories](https://github.com/promise96319/Kiln/security/advisories/new) rather
than in a public issue. Include the steps to reproduce, what an attacker could do, and the Kiln
version or commit.

You should hear back within a week. Once a fix is ready, we will credit you in the release notes
unless you prefer otherwise.

## Scope

In scope: Kiln's own code, for example the IPC bridge, path checks in the file panel, how Bot MCP
configuration is stored, and the handling of untrusted Markdown or HTML.

Out of scope: Claude Code, the Claude Agent SDK and Anthropic's services. Please report those to
Anthropic.
