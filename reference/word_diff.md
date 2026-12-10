# Browse word-level diffs of a file through its git history

Opens an interactive viewer. Pick the file and the two versions to
compare from the dropdowns at the top; every line of both versions is
shown side by side with changed words highlighted. Switch on *Three-way*
to compare two versions against their common ancestor, with conflicting
edits marked.

## Usage

``` r
word_diff(
  file = NULL,
  base = NULL,
  compare = NULL,
  theirs = NULL,
  three_way = !is.null(theirs),
  repo = NULL,
  viewer = c("dialog", "pane", "browser")
)
```

## Arguments

- file:

  File to compare. Defaults to the active editor tab.

- base, compare, theirs:

  Refs to start on (see
  [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)).

- three_way:

  Start in the three-way view?

- repo:

  Repository path. Defaults to the one containing `file`.

- viewer:

  Where to show the viewer: a large `"dialog"` window (the default in
  RStudio), the Viewer `"pane"` (the default in Positron), or the web
  `"browser"`.

## Value

`NULL`, invisibly, when the viewer closes.

## Details

With no arguments the viewer opens on the file in the active editor tab
and compares its last commit with the working tree (or with the unsaved
text in the editor). If the file has no uncommitted changes, it shows
the most recent commit that changed the file instead. During a merge,
the three-way view starts on the merge stages of a conflicted file.

The viewer never stages, commits or checks out in git. When comparing
the working tree on disk, each change offers *Keep* (`a`, mark reviewed)
and *Undo* (`x`, revert that single change on disk, with one-click
restore via `z`). A collapsible *Changed* bar (`Alt+Up`/`Alt+Down`)
steps through all modified files, *Review* exports a Markdown or JSON
audit record, and *Full screen* / *Pop out* expand the viewer when you
want more room. For `.qmd`, `.Rmd`, `.md` and `.tex` manuscripts, the
viewer also adds prose-only word counts, a clickable section *Outline*
(`o`), and filterable *Risks* flags (`r`/`R`, including rendered
equation and inline figure previews); changed image files open in a
visual *Side by side* / *Swipe* diff, and `.docx` files are converted on
the fly when `pandoc` is installed. The R console is busy while it is
open; press Esc or *Done* to close it.

## Examples

``` r
if (interactive()) word_diff("analysis/paper.qmd")
```
