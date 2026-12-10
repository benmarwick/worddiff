# Word-level diff of two (or three) texts

Shows every line of both versions side by side, with changed lines
tinted and changed words highlighted. Supply `base` as well to get a
three-way view (mine, base, theirs) with conflicting edits marked.

## Usage

``` r
diff_texts(
  old,
  new,
  base = NULL,
  filename = "file.txt",
  labels = NULL,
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

- old, new:

  Character vectors (lines, or one string) or `NULL` for a file that
  does not exist in that version. With `base`, `old` is shown as *Mine*
  on the left and `new` as *Theirs* on the right.

- base:

  Optional common ancestor for a three-way view.

- filename:

  Used to choose syntax colouring (`.R`, `.qmd`, `.Rmd`, `.md`, `.yml`,
  `.bib`, `.tex`) and to enable document helpers (prose word counts,
  section outline, meaning rules and Quarto/LaTeX risk flags).

- labels:

  Pane titles: two for a two-way view, three (mine, base, theirs) for a
  three-way view.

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

An htmlwidget. Print it to view it; save it with
[`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md).

## Examples

``` r
old <- c("We sampled 40 sites in 2019.", "Density declines with elevation.")
new <- c("We sampled 42 sites in 2019 and 2020.", "Density declines with elevation.")
diff_texts(old, new, filename = "chapter.qmd")

{"x":{"mode":"two","filename":"chapter.qmd","lang":"quarto","panes":[{"text":"We sampled 40 sites in 2019.\nDensity declines with elevation.","label":"Old","sublabel":""},{"text":"We sampled 42 sites in 2019 and 2020.\nDensity declines with elevation.","label":"New","sublabel":""}],"history":null,"options":{"view":null,"wrap":null,"ignoreWhitespace":false,"theme":"auto","toolbar":true,"meaning":true}},"evals":[],"jsHooks":[]}
```
