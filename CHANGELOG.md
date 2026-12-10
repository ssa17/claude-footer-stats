# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-12-10

### Fixed

- The 5-hour (or 7-day) usage limit disappeared right after it reset, when
  you actually had 100% left. Claude Code drops a window at its reset and only
  re-adds it after the next response; the missing window now shows
  `100% left` while the other plan window is present.
- A limit whose reset time has already passed now shows `100% left` instead
  of its stale percentage (and the spend limit drops its stale dollars).

## [0.1.0] - 2026-12-10

### Added

- Status line renderer for Claude Code: directory and git branch, `↑`/`↓`
  session tokens (totalled from the transcript and subagent transcripts,
  read incrementally), time spent in the API, `$` cost with a `~$/h` burn
  projection, a 10-cell context bar with tokens in context (yellow >70%, bold
  red >90%), usage left for the 5-hour and 7-day plan limits and any spend
  limit with reset countdowns, and the model.
- Fits the terminal width (`COLUMNS`), dropping the least important segments
  first.
- `install` / `uninstall` commands that edit only the `statusLine` key of
  Claude Code's settings, keep a one-time backup, and refuse to replace
  another status line without `--force`.
- Per-segment toggles, separator toggle, and a `mono` theme via
  `hide` / `show` / `theme` / `reset`, stored in `footer-stats.json`.
- `CLAUDE_FOOTER_STATS_DEBUG=1` to capture the raw session JSON.
- Demo image generated from the real renderer, test suite, CI on
  Linux and macOS, and a one-command release script.
