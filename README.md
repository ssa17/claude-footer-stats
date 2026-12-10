<p align="center">
  <b>claude-footer-stats</b><br>
  Colored session stats for the <a href="https://code.claude.com/docs/en/statusline">Claude Code status line</a>:
  tokens, time in the API, cost with an hourly burn projection, a context-window
  bar, and how much of your plan's usage limits is left.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License"></a>
  <a href="https://github.com/ssa17/claude-footer-stats/releases"><img src="https://img.shields.io/github/v/release/ssa17/claude-footer-stats" alt="Release"></a>
  <a href="https://github.com/ssa17/claude-footer-stats/actions/workflows/test.yml"><img src="https://github.com/ssa17/claude-footer-stats/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#customize">Customize</a> ·
  <a href="#how-the-numbers-work">How the numbers work</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

---

![claude-footer-stats example status lines](https://raw.githubusercontent.com/ssa17/claude-footer-stats/main/demo.svg)

```
~/workspace/my-app (main) │ ↑48.2k ↓5.4k │ api 3:12 │ $0.42 ~$1.81/h │ ▄▄▄▄▁▁▁▁▁▁ 38% · 76k │ 5h 77% left ↻2h10m  7d 59% left ↻3d11h │ Opus 5.5
```

## Install

**Requirements:** [Claude Code](https://code.claude.com/docs) and Node.js 22 or
newer on your `PATH`. No dependencies, no build step.

```bash
npm install -g claude-footer-stats
claude-footer-stats install
```

The status line appears on your next message in Claude Code. In a folder you
haven't trusted yet, Claude Code keeps every status line blank until you accept
its trust dialog.

`install` adds a `statusLine` entry to `~/.claude/settings.json` (or
`$CLAUDE_CONFIG_DIR/settings.json`) and leaves every other setting alone. It
backs up the original file once, to `settings.json.claude-footer-stats.bak`.
If you already have a status line, it refuses to replace it unless you pass
`--force`.

- **Update**: `npm install -g claude-footer-stats@latest`. No re-install needed.
  (With nvm, global packages are per Node version: after switching versions,
  install it again there and re-run `claude-footer-stats install`.)
- **Remove**: `claude-footer-stats uninstall`, then `npm uninstall -g claude-footer-stats`.
- **From a checkout**: `git clone`, then `node bin/cli.mjs install`. The status
  line points at that checkout, so edits show up on the next render.

## What you get

| Segment | Example | Meaning |
| --- | --- | --- |
| Directory + branch | `~/workspace/my-app (main)` | Current directory, `~` for home, plus the git branch (short SHA when detached) |
| Tokens | `↑48.2k ↓5.4k` | Session totals, including subagents. `↑` is new input (prompt plus cache writes, not cache re-reads), `↓` is output |
| API time | `api 3:12` | Total time spent waiting on the API this session |
| Cost | `$0.42 ~$1.81/h` | Session cost at API prices, plus a projection per hour of session time at your pace so far |
| Context | `▄▄▄▄▁▁▁▁▁▁ 38% · 76k` | How full the context is, one cell per 10%, then the tokens currently in it. On current Claude Code, 100% is where auto-compact kicks in. Yellow above 70%, **bold red** above 90% |
| Usage limits | `5h 77% left ↻2h10m` | What's left of your 5-hour and 7-day plan limits, and when each resets. With a spend limit (set by an org gateway) it also shows `spend 37% left ($314/$500)`. Green, then yellow below 30%, **bold red** below 10% |
| Model | `Opus 5.5` | The active model |

- **Readable on any theme**: values are bold, normal-intensity colors and
  everything else uses your terminal's default text color. No dim or grey text.
- **Stable layout**: tokens, API time and cost always show, with `0` / `—`
  placeholders before the first response. Context and usage limits only appear
  once Claude Code reports them.
- **Fits your terminal**: when the line is wider than the window, the least
  important segments drop out first (burn rate, API time, directory,
  branch, tokens, model, context, cost), so usage limits stay visible longest.
- **Never breaks the UI**: if anything goes wrong, the line collapses to a
  single plain message instead.

## Customize

Toggles are stored in `~/.claude/footer-stats.json` and apply on the next render.

```
claude-footer-stats status            list segments and theme
claude-footer-stats hide cost         hide a segment
claude-footer-stats show cost         bring it back
claude-footer-stats hide separator    spaces instead of │ between groups
claude-footer-stats theme mono        no colors at all
claude-footer-stats reset             back to defaults
```

Items: `directory`, `branch`, `tokens`, `timer`, `cost`, `burn`,
`context`, `limits`, `model`, `separator`. Themes: `default`, `mono`.

You can also edit the file by hand. Missing or invalid values fall back to the
default, which is to show everything:

```json
{
  "directory": true,
  "branch": true,
  "tokens": true,
  "timer": true,
  "cost": true,
  "burn": true,
  "context": true,
  "limits": true,
  "model": true,
  "separator": true,
  "theme": "default"
}
```

## How the numbers work

Claude Code runs the status line command after each new message (and on a few
other events) and passes it the session as JSON on stdin. Nothing is fetched
from the network.

- **Tokens** come from the session transcript, not the status line JSON: the
  JSON's token counts only cover what's in the context right now, so they drop
  after every compaction. The transcript (plus each subagent's) has the real
  totals. It's read incrementally, so a long session costs only its new lines.

- **Cost** is Claude Code's own `cost.total_cost_usd`. On a subscription
  plan you aren't billed per token, so read it as what the session would cost
  on the API.
- **Burn rate** (`~$/h`) is cost divided by wall-clock session time. It shows
  once the session is a minute old.
- **No tokens/second**: the status line only receives total API time, which
  includes prompt processing, network latency and retries, so any tok/s
  figure would be misleading. It's deliberately left out.
- **Context %** is Claude Code's own `used_percentage`. Since v2.1.336 it's
  measured against the auto-compact threshold, so 100% means compaction is
  imminent. Older versions measure against the full window.
- **Usage limits** come from `rate_limits`, which Claude Code only sends on
  claude.ai subscriptions (Pro, Max, Ultra) or behind a gateway with a spend
  limit, and only after the first response. Otherwise the segment is hidden.
  Claude Code drops a window when it resets and adds it back after your next
  response; in between, that window shows `100% left`.

**What a status line can't do:** it redraws when the session changes, not on a
timer, so there's no live spinner or ticking clock while Claude is working.

## Troubleshooting

**A segment never shows up.** Your Claude Code version may not send that
field. Capture what it does send:

```bash
# in ~/.claude/settings.json, prefix the command with the debug variable:
#   "command": "CLAUDE_FOOTER_STATS_DEBUG=1 node \"/path/to/cli.mjs\" render"
cat ~/.claude/footer-stats-last.json | jq .
```

Please attach that file (minus anything private) to a
[bug report](https://github.com/ssa17/claude-footer-stats/issues/new?template=bug_report.yml).

**The line says `claude-footer-stats: ...`.** That's the error fallback. The
message after the colon says what failed.

**The status line is blank.** Check that `node` is on the `PATH` Claude Code
starts with (`claude --debug` logs the command's stderr), and that you've
accepted the folder's trust dialog.

**Tokens show `↑— ↓—`.** The transcript couldn't be read. That's normal for
an instant after a session starts.

**Glyphs look misaligned.** Use a font with box-drawing and block elements
(Menlo, SF Mono, JetBrains Mono, Fira Code all work).

## Behavior & privacy

- Zero dependencies beyond Node.js
- **Small footprint**: reads the session JSON from stdin, the session's
  transcript files, and its own prefs file, and runs `git` to find the branch.
  It writes only its own files (prefs, and a read-offset cache for
  transcripts) and, during `install` / `uninstall`, the `statusLine` key in
  Claude Code's settings. No network, no credentials
- Security policy: [SECURITY.md](SECURITY.md)

## Development

Setup, ground rules, the test suite and the release flow live in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Related

- [pi-footer-stats](https://github.com/ssa17/pi-footer-stats): the same idea for the [pi](https://github.com/earendil-works/pi) coding agent
