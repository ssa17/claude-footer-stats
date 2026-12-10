# Security Policy

## Scope

`claude-footer-stats` is a status line command for Claude Code. By design it:

- reads the session JSON Claude Code pipes to it on stdin, its own prefs
  file (`~/.claude/footer-stats.json`, or under `$CLAUDE_CONFIG_DIR`), and the
  session transcript named by `transcript_path` plus its `subagents/*.jsonl`,
  only the `usage` token counts, to total tokens. It only opens `.jsonl` paths
- runs `git` read-only in the session's working directory to find the branch
- writes only:
  - its own prefs file, when you change a toggle
  - `footer-stats-cache.json`: per-transcript byte offsets and running token
    totals (numbers and message ids only, never message content)
  - the `statusLine` key of Claude Code's `settings.json`, and a one-time
    backup next to it, during `install` / `uninstall`
  - `footer-stats-last.json`, only when you opt in with
    `CLAUDE_FOOTER_STATS_DEBUG=1`
- performs **no network access** and handles **no credentials**

Any change that would add network access, write outside these files, or
touch credentials is a security regression and should be reported as one.

## Reporting a vulnerability

Please use GitHub's **private vulnerability reporting** for this repository
when available. Otherwise, open a public issue with minimal detail and ask
for a private contact channel.

Include wherever possible:

- Claude Code version (`claude --version`) and `claude-footer-stats --version`
- OS, terminal and Node.js version
- a minimal reproduction

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | ✅        |

Fixes are handled best-effort; there is no bug bounty.
