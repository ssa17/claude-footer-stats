# Contributing

Thanks for your interest in improving **claude-footer-stats**!

## Ground rules

The tool is deliberately small. Before opening a PR, make sure your change
fits these invariants:

- **Zero dependencies**: Node.js built-ins only, no build step
- **Pure renderer**: `src/render.mjs` turns session JSON into a string. Clock,
  home dir, git, transcript totals and terminal width are injected through
  `env`, so tests never depend on the machine they run on
- **Small footprint**: no network, no credentials, and no writes beyond what
  [SECURITY.md](SECURITY.md) lists
- **Degrades gracefully**: a render error collapses to one plain line and exits 0,
  never a stack trace in someone's status bar
- **Readable**: no dim (`\e[2m`) or bright-black (`\e[90m`) codes; a test enforces this

## Layout

```
bin/cli.mjs        the command (render, install, toggles)
src/render.mjs     pure renderer + formatting helpers
src/transcript.mjs session token totals from transcript JSONL (incremental)
src/config.mjs     prefs file and Claude Code settings I/O
tests/             node:test suites (hermetic: temp CLAUDE_CONFIG_DIR)
scripts/           demo generator, release flow
```

## Dev setup

```bash
git clone https://github.com/ssa17/claude-footer-stats.git
cd claude-footer-stats
node bin/cli.mjs install --force   # point your own Claude Code at the checkout
```

Edits apply on the next render. Pipe a captured input to iterate without
Claude Code:

```bash
echo '{"model":{"display_name":"Opus 5.5"},"cost":{"total_cost_usd":0.42}}' | node bin/cli.mjs render
```

## Testing

```bash
npm test
```

- **Required for every change**: the suite must pass before you commit
- New behavior needs new tests
- CLI tests run against a temporary `CLAUDE_CONFIG_DIR` and never touch your
  real `~/.claude`

## Demo image

`demo.svg` is generated from the real renderer. After any change to the
rendered line:

```bash
npm run demo
```

CI fails if `demo.svg` is stale.

## Releasing

Maintainers only. One command does the whole flow:

```bash
npm run release -- patch --dry-run   # preflight + tests + changelog check, changes nothing
npm run release -- patch             # or minor / major / X.Y.Z
```

It checks the tree is clean and synced on `main`, `gh` and `npm` are logged in
and the tag is free, runs the tests, and requires a `## [X.Y.Z]` section in
CHANGELOG.md. Then it bumps `package.json`, commits, tags, pushes, creates a
GitHub Release with that changelog section as the notes, publishes to npm and
waits until the version is live.

So before releasing, rename `## [Unreleased]` in CHANGELOG.md to
`## [X.Y.Z] - YYYY-MM-DD` and commit it.

The `publish` workflow is an optional alternative with npm provenance; see the
comment at the top of `.github/workflows/publish.yml` for the one-time setup.
