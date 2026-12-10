## Summary

<!-- What does this PR change and why? Link the related issue or discussion. -->

## Validation

<!-- How did you verify it? Paste the `npm test` output, and attach a
      status line screenshot for visual changes. -->

## Checklist

- [ ] `npm test` passes, and new behavior has new tests
- [ ] `npm run demo` re-run if the rendered line changed (CI checks demo.svg)
- [ ] User-visible changes have a CHANGELOG.md entry under `## [Unreleased]`
- [ ] No new dependencies, no network, no writes beyond the scope in SECURITY.md
- [ ] Render path still degrades to one plain line on errors
- [ ] No dim/grey SGR codes; glyphs are block elements, not ambiguous-width
