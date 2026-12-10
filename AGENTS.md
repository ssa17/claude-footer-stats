# AGENTS.md

Guidance for AI coding agents working in this repository. This file is the
canonical agent reference; CONTRIBUTING.md is the human-facing guide and
covers the same ground rules. If the two ever disagree, this file wins and
CONTRIBUTING.md should be updated to match.

## What this is

A Claude Code status line command. Claude Code pipes session JSON to
`bin/cli.mjs render` on stdin; `src/render.mjs` turns it into one ANSI line.
`src/transcript.mjs` totals session tokens from the transcript JSONL.
`src/config.mjs` handles the prefs file and the `statusLine` key in Claude
Code's `settings.json`. Distributed via npm (`claude-footer-stats`).

## Hard invariants

1. **Zero runtime dependencies, no build step.** Node.js ≥22 built-ins only.
2. **The renderer is pure.** Clock, home dir, git branch, transcript totals
   and terminal width go through the `env` argument; never read them directly
   inside `render()`.
3. **Small footprint** as scoped in SECURITY.md: no network, no
   credentials; writes only the prefs file, the transcript offset cache,
   `statusLine` in settings.json (plus its one-time backup), and the opt-in
   debug capture.
4. **Never break the host UI.** `render` must exit 0 and print exactly one
   line, falling back to `claude-footer-stats: <message>` on any error.
5. **Never clobber settings.** `install` refuses a foreign `statusLine`
   without `--force`, refuses to write an unparseable settings.json, and
   preserves every other key.
6. **Readability.** No dim (`2`) or bright-black (`90`) SGR codes.
7. **Glyph safety.** Block elements (`▄▁`) and the existing glyphs only;
   avoid ambiguous-width glyphs and emoji that render double-width.
8. **Test gate.** `npm test` must pass before commit; behavior changes need
   new tests. CLI tests must use a temp `CLAUDE_CONFIG_DIR`.
9. **Demo stays in sync.** Re-run `npm run demo` when the rendered line
   changes; CI diffs `demo.svg`.

## Input fields used

Reference: https://code.claude.com/docs/en/statusline

`workspace.current_dir` (fallback `cwd`), `model.display_name` (fallback
`model.id`), `cost.total_cost_usd`, `cost.total_duration_ms`,
`cost.total_api_duration_ms`, `context_window.total_input_tokens` (tokens in context NOW),
`context_window.used_percentage` (may be null; relative to the auto-compact
window since v2.1.336), `context_window.context_window_size`,
`rate_limits.{five_hour,seven_day}.{used_percentage,resets_at}` (epoch
seconds), `rate_limits.spend_limit.{used_percentage,used_usd,limit_usd,
resets_at}`, `transcript_path`. Any of them may be missing or non-numeric;
treat that as 0 or hide the segment, never print `NaN`.

**`context_window.total_*_tokens` are NOT session totals**: they describe the
most recent response's context. Session totals come from the transcript:
assistant lines repeat per content block with the same `message.id` and
identical `usage`, so count each id once; subagents live in
`<transcript without .jsonl>/subagents/*.jsonl`.

## Releasing

`npm run release -- <patch|minor|major|X.Y.Z> [--dry-run]`. Requires a
matching `## [X.Y.Z]` CHANGELOG section. Do not run a non-dry release unless
the user asks: it pushes, tags, creates a GitHub Release, and publishes to npm.
