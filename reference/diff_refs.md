# Word-level diff of a file between two points in its git history

A non-interactive version of
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md):
returns the diff as a widget, for printing, saving with
[`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md),
or embedding in a Quarto document.

## Usage

``` r
diff_refs(
  file,
  base = NULL,
  compare = "WORKTREE",
  theirs = NULL,
  repo = NULL,
  view = NULL,
  wrap = NULL,
  ignore_whitespace = FALSE,
  theme = NULL,
  meaning = TRUE,
  width = NULL,
  height = NULL
)
```

## Arguments

- file:

  Path to the file.

- base:

  Ref shown on the left. Defaults to the last commit that touched the
  file. In a three-way view, the common ancestor (default: the merge
  base of `compare` and `theirs`).

- compare:

  Ref shown on the right; *Mine* in a three-way view.

- theirs:

  Optional third ref for a three-way view.

- repo:

  Repository path. Defaults to the one containing `file`.

- view:

  `"split"`, `"unified"` or `"track"` (track changes). `NULL` remembers
  the viewer's last choice.

- wrap:

  Wrap long lines? `NULL` wraps prose files and not code.

- ignore_whitespace:

  Treat lines that differ only in spacing as equal.

- theme:

  `"auto"`, `"light"` or `"dark"`. `NULL` follows the IDE, or the
  reader's system setting in a knitted document.

- meaning:

  Show meaning checks on changed sentences (see
  [meaning-model](https://benmarwick.github.io/worddiff/reference/meaning-model.md))?
  The reader can still switch them on or off.

- width, height:

  Widget size, passed to
  [`htmlwidgets::createWidget()`](https://rdrr.io/pkg/htmlwidgets/man/createWidget.html).

## Value

An htmlwidget.

## Details

Refs can be commits, branches or tags, or `"WORKTREE"` (the file on
disk), `"INDEX"` (staged), `"CHECKPOINT"` (the snapshot taken by
[`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)),
or `":1"`, `":2"`, `":3"` (merge stages). For `.qmd`, `.Rmd`, `.md` and
`.tex` files, `diff_refs()` also discovers repository `.bib` files and
local figure assets for citation, cross-reference and figure risk checks
(including inline image previews). Changed image files (`.png`, `.jpg`,
`.jpeg`, `.gif`, `.webp`, `.svg`) render in a visual *Side by side* /
*Swipe* diff, and `.docx` files are converted via `pandoc` when
available.

## Examples

``` r
if (nzchar(Sys.which("git"))) {
  dir <- tempfile("worddiff-diff-refs-")
  dir.create(dir)
  system2("git", c("-C", shQuote(dir), "init", "-q"))
  f <- file.path(dir, "paper.qmd")
  writeLines("We sampled 40 sites.", f)
  system2("git", c("-C", shQuote(dir), "add", "paper.qmd"))
  system2("git", c("-C", shQuote(dir), "-c", "user.name=Example",
                   "-c", "user.email=example@localhost",
                   "commit", "-q", "-m", "Initial"))
  writeLines("We sampled 42 sites.", f)
  diff_refs(f)
  unlink(dir, recursive = TRUE)
}
```
