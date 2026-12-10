# Changelog

## worddiff 0.1.0

- **Positron companion extension (`positron-extension/`)**: adds an
  editor-title **Diff Active File** button, `Ctrl+Alt+D` / `Cmd+Alt+D`
  shortcut, Command Palette and Editor / Explorer / Source Control
  context menus (diff, diff against checkpoint, three-way diff,
  set/remove checkpoint, export HTML), and a live checkpoint indicator
  in the Positron status bar, using Positron’s native runtime API
  (`worddiff-positron-0.1.0.vsix` attached to GitHub Releases).
- **Usability polish & large-document hardening**:
  - **Inline figure visual diff modal**: clicking a figure risk chip (or
    *Compare image* in the Risks panel) inside a `.qmd`/`.Rmd`/`.md`
    diff opens the interactive Side-by-side / Swipe image comparator
    directly without leaving the manuscript.
  - **Risks panel severity filter**: toggle between *All* and *High
    only* in the Risks panel header (updating `r`/`R` stepping to
    match).
  - **Changed-file keyboard navigation**: step through changed files in
    [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
    with `Alt+Down` and `Alt+Up`.
  - **Optional `.docx` diffing**: when `pandoc` is installed, `.docx`
    Word manuscripts are converted in
    [`tempdir()`](https://rdrr.io/r/base/tempfile.html) and diffed
    word-by-word side by side (falling back cleanly if `pandoc` is
    absent).
  - **Large-manuscript performance & edge-case hardening**: 2,000-line
    Quarto manuscripts diff and analyse in ~20 ms (up to 15x faster on
    large moved blocks and 6x faster on huge hunks), with fixes for
    Quarto `$$ {#eq-id}` blocks, YAML block scalars, nested fenced divs,
    HTML comments, currency suffixes, and deeply nested math.
- **Quarto & academic document diff suite**:
  - **Prose-only word count & net delta** in the status bar (e.g.,
    `Prose: 45 → 50 (+5)`), excluding YAML front matter, fenced code
    chunks, comments, and markup.
  - **Section outline & per-section change map** (`Outline` button or
    `o` key): clickable heading pills with per-section change counts and
    high-risk badges to jump directly to modified sections.
  - **Inline executable code guard**: flags edits or removals of inline
    `` `r ...` `` / `` `{r}` `` / `` `{python}` `` expressions and
    elevates replacements with hardcoded numbers to high risk.
  - **YAML front-matter & execution-policy diff**: highlights changes to
    `execute.eval`, `freeze`, `cache`, `bibliography`, `csl`, and
    `filters` as high risk, and title/author/format/date edits as
    checks.
  - **Math / LaTeX equation diffing & rendered preview**: detects edited
    inline and display equations, elevates sign or relation flips to
    high risk, and opens a zero-dependency rendered Before vs. After
    preview modal when clicking a math risk chip.
  - **Markdown pipe-table & figure diffing + visual image diff**: flags
    table structure changes and numeric cell edits, checks figure
    paths/captions and missing local image files, and compares changed
    image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`)
    visually with Side-by-side and interactive Swipe slider views.
  - **Footnotes, callouts & Quarto shortcodes**: flags undefined
    footnote references or deleted referenced definitions, callout type
    changes, and `{{< include >}}` / `{{< embed >}}` shortcode edits.
- **Meaning model upgraded to Transformers.js v4.3.2 with optional
  WebGPU**: uses the ONNX Runtime Web `.asyncify` runtime with automatic
  WebGPU acceleration (`meaning_model_download(webgpu = TRUE)` for
  `fp16` on `shader-f16` GPUs, or `"q4"` / `"fp32"` for all WebGPU GPUs)
  and automatic fallback to WASM (`q8`). All model requests are locked
  to the local server.
- **Viewer usability improvements**: added **Full screen** and **Pop
  out** (resizable browser window with multi-session keep-alive) buttons
  in
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md),
  wider wrapping commit dropdowns clamped to the viewport, instant
  custom hover tooltips on commit history circles (ref, date, message,
  author, AI badge), and clickable meaning-highlighted words/sentences
  that open the meaning popover directly.
- **Review progress & exportable record** in
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md):
  tracks per-file review progress across the session (green `✓`
  checkmarks and `1 of 2 reviewed` summary in the *Changed* bar) and
  adds a *Review* dialog to inspect summary counts, attach an optional
  reviewer note, and export a structured Markdown (`.md`) or JSON
  (`.json`) audit record listing files reviewed, changes kept and
  undone, risk flags, and disk actions taken.
- **Moved-text detection** and **Hide cosmetic** filter in two-way
  diffs: paragraphs or blocks relocated elsewhere in the file (exact or
  lightly edited) are tinted teal with clickable *Moved to / Moved from
  line N* jump pills instead of plain deletions and insertions; purely
  cosmetic blocks (blank lines, whitespace, re-wrapped prose, curly
  quotes and dashes) can be muted and skipped during `n`/`p` navigation
  with *Hide cosmetic* (`f`).
- **Risk flags** for Quarto, R Markdown, Markdown and LaTeX diffs (in
  both
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md),
  [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
  and saved HTML): checks added/changed citations against `.bib` files
  declared in YAML, `_quarto.yml` or the repository; flags broken
  cross-references (`@fig-`, `@tbl-`, `@sec-`, `\ref{}`) and removed
  labels still referenced elsewhere; and highlights edits inside
  executable code chunks (elevating execution options such as
  `#| eval: false` to high severity). Step through flags with `r` / `R`
  or open the *Risks* panel.
- Per-change **Keep** and **Undo** in the diff viewer: mark individual
  changes as kept (`a`, or click *Keep*; progress shows in the status
  bar and ruler) or revert any single change back to the left pane on
  disk (`x`, or click *Undo* / *Restore file* when comparing the working
  tree). Line endings and trailing newlines are preserved, stale files
  on disk are never overwritten, and *Undo revert* (`z`) restores the
  exact previous bytes on disk.
- [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  now lists all files changed since the checkpoint (or since `HEAD` when
  no checkpoint is set) in a collapsible *Changed* bar and at the top of
  the *File* dropdown, with `A`/`M`/`D`/`R` status badges, previous/next
  file stepping, and persistent `CHECKPOINT` comparison as you switch
  files.
- Commits authored or co-authored by AI assistants (detected from
  standard trailers such as `Co-Authored-By`, bot identities, and
  generation footers) now show subtle AI badges in the version
  dropdowns, pane headers and history strip.
- [`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  snapshots the working tree, untracked files included, without
  committing, staging or touching any file, so edits made afterwards (by
  you or an AI assistant) can be reviewed against it: pick *Checkpoint*
  in the
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  dropdowns, or use `base = "CHECKPOINT"`.
  [`checkpoint_files()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  lists the files changed since;
  [`checkpoint_info()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  and
  [`checkpoint_remove()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  manage it. Also an addin, *Set a worddiff checkpoint*.
- First version: an RStudio addin and htmlwidget for word-level,
  side-by-side diffs of a file between any two points in its git
  history.
- Split, unified and track-changes views; three-way view with conflicts
  marked.
- Syntax colouring for R, Quarto, R Markdown, Markdown, YAML, BibTeX and
  LaTeX.
- History strip, keyboard navigation, copy and restore of removed text,
  double-click to open a line in the editor, and self-contained HTML
  export.
- A *Get started* vignette.
- With several diffs on one page (a vignette, a Quarto document),
  keyboard shortcuts act only on the diff last clicked or focused. Each
  diff is labelled for screen readers.
- Diffs in knitted documents follow the reader’s light or dark setting
  rather than the IDE theme of whoever knitted them.
- Meaning checks: changed sentences whose meaning may have flipped,
  become stronger or weaker, or whose numbers changed are marked with a
  badge. Rules catch negation, opposite words, comparison signs, hedges
  and boosters, association against cause, quantifiers and numbers.
  Press `m` and `M` to step through them; the *Meaning* panel lists them
  all.
  [`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
  and
  [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
  gain `meaning = TRUE`.
- An optional entailment model (nli-deberta-v3-xsmall, run in the
  browser with Transformers.js) reads each changed pair of sentences
  both ways in the
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  viewer.
  [`meaning_model_download()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md),
  [`meaning_model_status()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md),
  [`meaning_model_dir()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  and
  [`meaning_model_remove()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  manage it. Nothing is downloaded unless you ask, and no text leaves
  your computer.
