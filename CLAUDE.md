# worddiff: notes for Claude Code

An R package (RStudio and Positron addin plus an htmlwidget) by Ben
Marwick, MIT licence, that shows word-level, side-by-side git diffs of
Quarto, R Markdown, Markdown, R, YAML, BibTeX and LaTeX files. It
started in a claude.ai chat, where R could not be run; this file carries
that context.

## Layout

- `R/git.R`: git through
  [`system2()`](https://rdrr.io/r/base/system2.html) with
  [`shQuote()`](https://rdrr.io/r/base/shQuote.html). Commits, refs and
  file lists, plus blobs read as raw bytes through temp files (with a
  brief read retry on Windows for transient locks). Also renames
  (`--follow -M`), merge stages `:1` `:2` `:3`, pseudo-refs (`WORKTREE`,
  `INDEX`, `EDITOR`, `HEAD`), working-tree changed files
  (`git_changed_files()`), and AI-commit detection
  (`detect_ai_commit()`).
- `R/checkpoint.R`:
  [`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md),
  [`checkpoint_info()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md),
  [`checkpoint_files()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md),
  [`checkpoint_remove()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  and an addin. A snapshot of the working tree at
  `refs/worddiff/checkpoint`, built with a temporary `GIT_INDEX_FILE`,
  `write-tree` and `commit-tree` under a fixed `worddiff` identity, so
  HEAD, the index and the files are untouched. Read as the `CHECKPOINT`
  pseudo-ref; offered in the dropdowns only when one exists (the default
  comparison is unchanged).
- `R/edit.R`: safe working-tree edits (`apply_hunk_revert()`,
  `restore_file_snapshot()`) for per-change *Undo* and *Undo revert* in
  the gadget, preserving CRLF/LF and trailing newlines, guarding against
  stale disk changes and path traversal.
- `R/risk.R`: bibliography discovery (`bib_keys_for_file()`), BibTeX key
  extraction (`extract_bib_keys()`) from YAML front matter,
  `_quarto.yml`, LaTeX `\bibliography{}` / `\addbibresource{}`, or
  repository `.bib` files, and local figure asset existence & inline
  preview collection (`doc_assets_for_file()`).
- `R/review.R`: session review progress (`file_is_reviewed()`,
  `build_review_record()`) and Markdown/JSON audit record exporters
  (`format_review_markdown()`, `write_review_record()`).
- `R/payload.R`: builds the JSON the viewer reads (`make_payload()`),
  including base64 data-URI encoding for changed image files (`png`,
  `jpg`, `jpeg`, `gif`, `webp`, `svg`) and optional `.docx` conversion
  via `pandoc` in [`tempdir()`](https://rdrr.io/r/base/tempfile.html).
- `R/widget.R`:
  [`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md),
  [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md),
  [`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md),
  Shiny bindings.
- `R/app.R`:
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  and the gadget (bslib, selectize dropdowns for commits and files,
  collapsible changed-files bar for checkpoint or uncommitted edits,
  history strip). It opens in a dialog in RStudio and in the pane in
  Positron.
- `R/meaning.R`: the optional meaning model (download, status, serve).
- `inst/htmlwidgets/lib/worddiff/`: plain JavaScript, no build step.
  - `worddiff-engine.js`: Myers diff, similarity pairing, word diff,
    three-way alignment, hunk revert, moved-text detection,
    cosmetic-change classification.
  - `worddiff-highlight.js`: line tokenizers.
  - `worddiff-meaning.js`: meaning rules, sentence pairing, the model
    worker.
  - `worddiff-risk.js`: risk flags for citations (against `.bib`),
    cross-references, executable code chunks, inline code guards, YAML
    front-matter/execution policy, math/LaTeX equations, Markdown pipe
    tables, figures/missing images, footnotes, callouts, and Quarto
    shortcodes.
  - `worddiff-quarto.js`: prose-only word counting, clickable section
    outline mapping, and zero-dependency LaTeX math HTML renderer.
  - `worddiff-view.js`: rendering, toolbar, keys, badges, panels (with
    Risks `All`/`High only` filter), section outline strip, rendered
    math preview modal, inline figure comparison modal, and visual image
    diff (side-by-side & swipe).
  - `worddiff.css`: themes.
- `tools/`: developer tools, not built into the package. See
  `tools/README.md`.
- `positron-extension/`: zero-dependency Positron companion extension
  (`benmarwick.worddiff-positron`, ignored in `.Rbuildignore`),
  contributing editor-title button, Command Palette / context menus,
  `Ctrl+Alt+D` / `Cmd+Alt+D` shortcut, live checkpoint status bar, and
  `worddiff` settings.

## Checks

``` sh
node --test tools/js-tests/*.test.js            # 57 tests, all pass
node --test positron-extension/test/*.test.js   # 6 tests, all pass
python3 tools/meaning-harness/drive.py          # 38 browser checks with a stand-in model, all pass
```

``` r

devtools::document(); devtools::check()          # 0 errors, 0 warnings (Windows, R 4.5.0)
```

The only NOTE seen locally is “unable to verify current time” (no
network time server), which is not a package problem.

## Verified (2026-12-09, Windows 10, R 4.5.0)

- `devtools::check()`: 0 errors, 0 warnings, 0 notes; 298 `testthat`
  expectations, none skipped (checkpoint, AI-commit badge,
  changed-files, per-change keep/undo, risk-flag, review-record,
  v4/WebGPU meaning, Quarto diff suite, inline figure preview, and
  optional `.docx` pandoc diff tests). `man/*.Rd` and `NAMESPACE` are
  now generated by `document()`; the roxygen comments in `R/` are the
  source of truth.
- Transformers.js v4.3.2 + WebGPU: upgraded `R/meaning.R` and
  `worddiff-meaning.js` to `@huggingface/transformers@4.3.2` and
  `onnxruntime-web@1.31.0-dev.20260914-8d85527a0` (`.asyncify`), with
  local `remoteHost` routing + `env.fetch` allowlist locked to
  `worddiff-meaning/`. Verified live in Chromium on NVIDIA Pascal
  (`fp16: false`): `q4` ran on `device: "webgpu"`, passed self-check and
  scored all 4 pairs accurately
  (`Model on: read 4 sentence pairs here (WebGPU).`), while `fp16`-only
  and GPU-disabled runs fell back cleanly to WASM (`q8`).
- The real meaning model:
  [`meaning_model_download()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  fetched 118 MB. In `word_diff(viewer = "browser")`, driven by headless
  Chrome, the worker loaded in about 6 s, passed its self-check and
  scored every changed sentence pair with sensible probabilities
  (negation gives contradiction, paraphrase gives entailment both ways,
  a dropped booster gives one-way entailment). No JS exceptions or
  console messages.
- RStudio 2026.11.0 dialog viewer (Electron 44, Chrome 152), driven over
  CDP (`rstudio.exe --remote-debugging-port=9333`; the dialog is an
  iframe in the main page): the model loaded and passed its self-check
  both from disk and straight after *Download the model* in the panel.
  The dialog is served directly from `127.0.0.1:<port>` (no proxy);
  `crossOriginIsolated` is false, so one thread. A one-off stick on
  “Loading” is fixed (Ben confirmed); the panel names the loading stage
  (worker, library, tokenizer, model, check).
- Positron 2026.11.1 build 4 (Code OSS 1.138.0, Chrome 148), driven over
  CDP (`Positron.exe --remote-debugging-port=9334`):
  `word_diff(..., base = "CHECKPOINT")` opened automatically in the
  Viewer pane (`http://127.0.0.1:<port>/?_positronRender=0`,
  `crossOriginIsolated` is false, so one thread). The real meaning model
  loaded in about 6.5 s, passed its self-check and scored all 4 changed
  sentence pairs accurately (negation flip, paraphrase, dropped booster,
  changed number), with no page errors. Fixed a transient Windows
  `Permission denied` read in `git_raw()` and button label wrapping in
  narrow panes spotted during the Positron run. Also verified the
  companion extension (`benmarwick.worddiff-positron`) live over CDP:
  status bar item and editor title **Diff Active File (`Ctrl+Alt+D`)**
  button appeared on `paper.qmd` and launched
  [`worddiff::word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  into the Viewer pane on click.

## Decisions already made

- Default comparison: the last commit that touched the file against the
  working tree. With no uncommitted changes, the two latest commits.
  With unsaved edits, `EDITOR`.
- Three-way view ships now, with conflict detection; it uses merge
  stages during a conflict, otherwise the upstream or another branch
  against the merge base.
- File types: `.qmd`, `.Rmd`, `.md`, `.R`, `.yml`, `.bib`, `.tex`, plain
  text, plus visual diffs for image files (`.png`, `.jpg`, `.jpeg`,
  `.gif`, `.webp`, `.svg`) and optional `.docx` diffs via `pandoc`.
- Meaning checks have two stages:
  - Rules always run, including in saved HTML and knitted documents.
    They cover negation, opposite words, comparison signs, hedges and
    boosters, association against cause, quantifiers and numbers.
  - The model (nli-deberta-v3-xsmall) runs in a Web Worker in the gadget
    only, reads each changed sentence pair both ways, and gives one of:
    same, stronger, weaker, flipped, changed.
  - Local by default: nothing is downloaded unless the user asks, and no
    text leaves the computer.
  - Shown as hints, never verdicts.
- CRAN: only write to tempdir in examples, tests and vignettes; keep the
  package under 5 MB; vignettes use
  [`rmarkdown::html_vignette`](https://pkgs.rstudio.com/rmarkdown/reference/html_vignette.html).

## Conventions

- Author and copyright line: Ben Marwick. MIT licence.
- JavaScript: ES5 style (var, functions), UMD modules that also load in
  Node for tests. Non-ASCII characters go in as `\uXXXX` escapes.
- R \>= 4.0. Imports are bslib, htmltools, htmlwidgets, jsonlite,
  rstudioapi, shiny, tools and utils; everything else goes in Suggests.
- Plain, concrete wording in UI text and docs.

## Completed milestones (v0.1.0)

- AI-edit review workflow: checkpoint, changed-files bar
  (`Alt+Up`/`Alt+Down`), AI-commit badges, per-change Keep/Undo/Undo
  revert, moved-text & Hide cosmetic filtering, and review progress with
  Markdown/JSON audit export.
- Quarto & academic diff suite: prose-only word count, clickable section
  outline, 11-kind risk engine (citations, cross-refs, code chunks,
  inline code guard, YAML policy, math with rendered preview, pipe
  tables, figures with missing-file check & inline preview modal,
  footnotes, callouts, shortcodes), Risks `All`/`High only` filter,
  visual Side-by-side/Swipe image diffs, optional `.docx` pandoc diffs,
  and 2,000-line performance hardening.
- Transformers.js v4.3.2 with optional WebGPU (`fp16`/`q4`/`fp32`) +
  WASM fallback, pkgdown site live on GitHub Pages, `v0.1.0` GitHub
  Release, and Positron companion extension (`positron-extension/`).
