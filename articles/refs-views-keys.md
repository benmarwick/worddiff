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

| Extensions | Highlighter / view | Meaning rules | Document helpers & risk flags |
|----|----|:--:|----|
| `.qmd`, `.Rmd` | Quarto / R Markdown | Yes | Prose word count, section outline, full 11-kind risk suite |
| `.md`, `.markdown` | Markdown | Yes | Prose word count, section outline, full 11-kind risk suite |
| `.tex` | LaTeX | Yes | Prose word count, section outline, citations, cross-refs, equations |
| `.R`, `.Rprofile` | R | Comments only | — |
| `.yml`, `.yaml`, `_quarto.yml` | YAML | — | — |
| `.bib` | BibTeX | — | — |
| `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg` | Visual image diff | — | Side by side & Swipe slider |
| `.docx` | Markdown (via pandoc, if installed) | Yes | Converted via temporary folder on the fly |
| `.py`, `.sh`, `.sql`, `.js`, other | Language / plain text | Plain text only | — |

## Views, navigation and viewer controls

- **Split**: both versions side by side with aligned rows.
- **Unified**: single column with removed lines stacked above added
  lines.
- **Track changes**: inline reading view for prose (deletions struck
  through, insertions underlined).
- **Three-way**: Mine (left), Base (middle), Theirs (right), with
  colliding edits highlighted in amber.
- **Section outline (`o`)**: clickable heading strip across the top of
  `.qmd`, `.Rmd`, `.md` and `.tex` diffs showing change counts and
  high-risk badges per section.
- **Moved blocks**: relocated paragraphs/blocks tinted teal with
  clickable *Moved to / Moved from line N* links.
- **History strip tooltips**: hovering or focusing any commit dot on the
  history strip immediately displays its short SHA, date, author, AI
  badge and commit subject; click to pick Base (Shift/Alt-click for
  Compare) or drag the B and C handles.
- **AI commit badges**: commits authored or co-authored by AI assistants
  (Claude, Copilot, Cursor, Codex, Aider, Gemini, Devin, or
  `Generated-By:` trailers) show a purple badge in dropdowns, pane
  headers and the history strip.
- **Full screen & Pop out**: in
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md),
  **Full screen** expands the viewer to fill the display (useful in
  narrow IDE panes), and **Pop out** opens the live session in a
  resizable web browser window.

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

In the **Risks** panel, use the **All / High only** filter to focus on
high-severity items first. Equation chips open a rendered Before/After
preview modal, and figure chips open an inline Side by side / Swipe
image preview when local image versions are available.

| Kind | High severity (`!`) | Check (`⚠`) |
|----|----|----|
| **Citation** | Added key missing from `.bib` | Valid citation added, or citation removed |
| **Cross-reference** | Broken `@fig-`/`@tbl-`/`@sec-`/`@eq-`/`\ref{}` target, or removed label still referenced | Cross-reference retargeted to another existing label |
| **Code chunk** | Execution option changed (`eval`, `cache`, `error`, `include`, `freeze`) | Code lines inside an executable chunk modified |
| **Inline code** | Inline executable expression (`` `r …` ``) removed or replaced with a hardcoded number | Inline executable expression edited |
| **YAML header** | Execution or bibliography setting changed (`execute`, `eval`, `freeze`, `cache`, `error`, `bibliography`, `csl`, `engine`, `filters`) | Other YAML front-matter metadata edited |
| **Equation** | Sign or relation operator changed in inline or display math | Equation edited (clickable rendered preview) |
| **Table** | Markdown pipe-table header row or column count changed | Pipe-table cell values edited (counts numeric edits) |
| **Figure** | Referenced local image file missing on disk | Image path changed or caption/alt text edited (clickable inline image preview) |
| **Footnote** | Undefined `[^id]` reference, or removed definition still referenced | — |
| **Callout** | — | Quarto `.callout-*` block added, removed or type changed |
| **Shortcode** | `{{< include >}}` or `{{< embed >}}` shortcode changed | Other Quarto `{{< ... >}}` shortcode edited |

## Keyboard shortcuts

| Key | Action |
|----|----|
| `n` / `j` | Next change (skips hidden cosmetic changes) |
| `p` / `k` | Previous change |
| `Alt+Down` / `Alt+Up` | Next / previous changed file (in [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)) |
| `a` | Keep (mark reviewed) or unmark the current change |
| `x` | Undo the current change on disk (when comparing `WORKTREE` in [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)) |
| `z` | Restore the last undone change on disk (`Undo revert`) |
| `m` / `M` | Next / previous meaning check |
| `r` / `R` | Next / previous risk flag |
| `o` | Show or hide the section outline strip |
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
| `Esc` | Close an open popover/panel, exit full screen, or close the viewer |

Double-click any line in an editable working-tree pane to jump directly
to that line in your editor. Hover over removed text on the left pane to
**Copy** or **Restore** it at the cursor.

## Positron companion extension & keyboard shortcut

In RStudio, bind **Word diff (git)**, **Word diff (three-way)** or **Set
a worddiff checkpoint** via *Tools \> Modify Keyboard Shortcuts*. In
Positron (which has no Addins menu), install the companion extension
(`benmarwick.worddiff-positron`) from the `.vsix` attached to the GitHub
Release (or build it from `positron-extension/` with
`npx @vscode/vsce package`):

``` sh
positron --install-extension worddiff-positron-0.1.0.vsix
```

The extension adds a **Diff Active File** icon in the editor title bar,
`Ctrl+Alt+D` / `Cmd+Alt+D` shortcut, Explorer / Source Control context
menus, Command Palette commands (diff, diff against checkpoint,
three-way diff, set/remove checkpoint, export HTML), and a live
checkpoint indicator in the status bar.

If you prefer not to install the extension, open the Command Palette,
run **Preferences: Open Keyboard Shortcuts (JSON)**, and add an entry to
`keybindings.json`:

``` json
[
  {
    "key": "ctrl+alt+d",
    "command": "workbench.action.executeCode.console",
    "when": "editorTextFocus",
    "args": {
      "langId": "r",
      "code": "worddiff::word_diff()",
      "focus": false
    }
  }
]
```
