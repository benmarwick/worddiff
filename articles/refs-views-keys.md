# Refs, views and keys

A concise reference for every version ref, file type, risk flag, meaning
check and keyboard shortcut in worddiff.

## Refs and pseudo-refs

Pass any git commit SHA, branch, tag or relative ref (`HEAD~3`, `main`,
`v0.1.0`) to `base`, `compare` or `theirs` in
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
and
[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md),
or use one of worddiff’s pseudo-refs:

| Ref | Meaning |
|----|----|
| `"WORKTREE"` | The file currently on disk |
| `"EDITOR"` | Unsaved text open in the active RStudio editor tab ([`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md) only) |
| `"INDEX"` | The staged version in the git index |
| `"CHECKPOINT"` | The snapshot taken by [`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md) (`refs/worddiff/checkpoint`) |
| `"HEAD"` | The latest commit on the current branch |
| `":1"` | Merge base (stage 1) during a merge conflict |
| `":2"` | Ours / `HEAD` (stage 2) during a merge conflict |
| `":3"` | Theirs / `MERGE_HEAD` (stage 3) during a merge conflict |

### Default comparison in `word_diff()`

- **Two-way**: compares the last commit that touched the file against
  `WORKTREE` (or `EDITOR` if the active tab has unsaved edits). If there
  are no uncommitted changes, it compares the two most recent commits
  for that file. When launched with `base = "CHECKPOINT"`, `CHECKPOINT`
  stays selected as you switch files.
- **Three-way**: during a merge conflict, opens `:2` (Mine), `:1` (Base)
  and `:3` (Theirs). Otherwise compares `WORKTREE` against the upstream
  or another branch using their `git merge-base`.

## File types and syntax colouring

| Extensions | Highlighter | Meaning rules | Risk flags |
|----|----|:--:|:--:|
| `.qmd`, `.Rmd` | Quarto / R Markdown | Yes | Citations, cross-refs, code chunks |
| `.md`, `.markdown` | Markdown | Yes | Citations, cross-refs, code chunks |
| `.tex` | LaTeX | Yes | Citations, cross-refs |
| `.R`, `.Rprofile` | R | Comments only | — |
| `.yml`, `.yaml`, `_quarto.yml` | YAML | — | — |
| `.bib` | BibTeX | — | — |
| `.py`, `.sh`, `.sql`, `.js`, other | Language / plain text | Plain text only | — |

## Views and badges

- **Split**: both versions side by side with aligned rows.
- **Unified**: single column with removed lines stacked above added
  lines.
- **Track changes**: inline reading view for prose (deletions struck
  through, insertions underlined).
- **Three-way**: Mine (left), Base (middle), Theirs (right), with
  colliding edits highlighted in amber.
- **Moved blocks**: relocated paragraphs/blocks tinted teal with
  clickable *Moved to / Moved from line N* links.
- **AI commit badges**: commits authored or co-authored by AI assistants
  (Claude, Copilot, Cursor, Codex, Aider, Gemini, Devin, or
  `Generated-By:` trailers) show a purple badge in dropdowns, pane
  headers and the history strip.

## Meaning checks and risk flags

### Meaning-check verdicts

| Verdict | Trigger |
|----|----|
| **Meaning flipped?** | Negation added/removed, opposite word, reversed comparison sign (`<` vs `>`), or NLI contradiction |
| **Stronger claim?** | Hedge removed, booster added, association turned causal, wider quantifier, or one-way NLI entailment |
| **Weaker claim?** | Hedge added, booster removed, causal softened to association, narrower quantifier, or reverse NLI entailment |
| **Number changed** | Numeric value or number word edited in prose |
| **Same meaning** | Paraphrase confirmed in both directions by the optional local model |

### Risk flags

| Kind | High severity (`!`) | Check (`⚠`) |
|----|----|----|
| **Citation** | Added key missing from `.bib` | Valid citation added, or citation removed |
| **Cross-reference** | Broken `@fig-`/`@tbl-`/`@sec-`/`\ref{}` target, or removed label still referenced | Cross-reference retargeted to another existing label |
| **Code chunk** | Execution option changed (`eval`, `cache`, `error`, `include`, `freeze`) | Code lines inside an executable chunk modified |

## Keyboard shortcuts

| Key | Action |
|----|----|
| `n` / `j` | Next change (skips hidden cosmetic changes) |
| `p` / `k` | Previous change |
| `a` | Keep (mark reviewed) or unmark the current change |
| `x` | Undo the current change on disk (when comparing `WORKTREE` in [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)) |
| `z` | Restore the last undone change on disk (`Undo revert`) |
| `m` / `M` | Next / previous meaning check |
| `r` / `R` | Next / previous risk flag |
| `f` | Hide or show cosmetic changes |
| `u` | Cycle Split, Unified and Track changes |
| `s` | Swap Base and Compare |
| `[` / `]` | Move Base back / forward one commit on the history strip |
| `{` / `}` | Move Compare back / forward one commit on the history strip |
| `w` | Toggle line wrapping |
| `i` | Toggle ignore whitespace |
| `c` | Toggle colour-blind palette (blue and orange) |
| `d` | Cycle light, dark and automatic theme |
| `?` | Show keyboard shortcuts |
| `Esc` | Close an open popover/panel, or close the viewer |

Double-click any line in an editable working-tree pane to jump directly
to that line in your editor. Hover over removed text on the left pane to
**Copy** or **Restore** it at the cursor.
