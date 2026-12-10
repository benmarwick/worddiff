# Get started with worddiff

``` r

library(worddiff)
```

git keeps every version of a chapter you write, but its diffs work line
by line. Change one word in a paragraph and git shows the whole
paragraph as removed and added again. worddiff shows you the words that
changed, side by side, on every line of the file.

In this vignette you will compare two drafts of a short text, then two
commits from a git repository, and then open the viewer on a file of
your own. It takes about ten minutes.

## Before you start

You need git. In RStudio you can use the addin; in Positron (where
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
opens automatically in the Viewer pane), install the `worddiff-positron`
companion extension (which adds an editor-toolbar button, `Ctrl+Alt+D` /
`Cmd+Alt+D` shortcut and status bar checkpoint menu) or call
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
from the console. Check that R can find git:

``` r

Sys.which("git")
```

If the result is empty, install git from <https://git-scm.com/> and
restart R.

## Your first diff

[`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
compares two versions of any text. Here are two drafts of the same short
passage:

``` r

old <- c(
  "We sampled 40 sites in 2019.",
  "",
  "Density declines with elevation."
)
new <- c(
  "We sampled 42 sites in 2019 and 2020.",
  "",
  "Density declines with elevation and slope."
)
diff_texts(old, new, filename = "chapter.qmd", height = 260)
```

Changed lines are tinted, and the words that changed inside them are
highlighted: 40 became 42, and “and 2020” and “and slope” are new. The
file name tells worddiff which syntax colouring to use.

Click the diff, then press `n` and `p` to step through the changes, or
`?` to see every key.

## A diff from your git history

[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
does the same for a file in a git repository, reading each version from
its history. So that you can try it without touching your own work, the
next chunk builds a small throwaway repository in a temporary folder and
commits the two drafts. With your own files you skip this step.

``` r

repo <- tempfile("worddiff-demo-")
dir.create(repo, showWarnings = FALSE, recursive = TRUE)
git <- function(...) {
  system2("git", shQuote(c("-C", repo, "-c", "user.name=Demo",
                           "-c", "user.email=demo@example.org", ...)),
          stdout = FALSE, stderr = FALSE)
}
git("init", "-q")
writeLines(old, file.path(repo, "chapter.qmd"))
git("add", ".")
git("commit", "-q", "-m", "First draft")
writeLines(new, file.path(repo, "chapter.qmd"))
git("commit", "-q", "-a", "-m", "Add 2020 season")
```

Now compare the two commits. `HEAD` is the latest commit and `HEAD~1` is
the one before it:

``` r

diff_refs(file.path(repo, "chapter.qmd"), base = "HEAD~1", compare = "HEAD",
          height = 300)
```

`base` is shown on the left and `compare` on the right. Each can be a
commit, a branch or a tag, or `"WORKTREE"` for the file as it is on disk
now, which is the default for `compare`.

## The viewer in RStudio and Positron

Day to day you don’t need to name versions at all. Open a file that is
in a git repository, then choose **Addins \> Word diff (git)** in
RStudio, or run:

``` r

word_diff()
```

In RStudio the viewer opens in a large dialog; in Positron it opens in
the Viewer pane (use **Full screen** or **Pop out** whenever you want
more room). Positron users can launch it in one click with the
`worddiff-positron` companion extension (`Ctrl+Alt+D` / `Cmd+Alt+D`), or
bind
[`worddiff::word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
in `keybindings.json` (see *Refs, views and keys*).

![The worddiff viewer comparing a Quarto chapter’s commit from 9
November with the working tree. A history strip runs across the top with
markers B and C. In the two panes below, a changed sentence about
sampled sites is tinted, and the added words “stratified by elevation
band” are highlighted in green.](figures/viewer.png)

The worddiff viewer comparing a Quarto chapter’s commit from 9 November
with the working tree. A history strip runs across the top with markers
B and C. In the two panes below, a changed sentence about sampled sites
is tinted, and the added words “stratified by elevation band” are
highlighted in green.

The viewer opens on the file in your active editor tab and compares its
last commit with what is on disk. Use the dropdowns at the top to pick
any file and any two versions, hover over commit dots on the history
strip for instant commit details, or drag the B and C markers to move
through the file’s commits. Double-click a line on the working-tree side
to jump to it in the editor. Press Esc, or click **Done**, to close the
viewer; the R console is busy while it is open.

The viewer never stages, commits or checks out in git. When comparing
the working tree, each change offers **Keep** (`a`) and **Undo** (`x`),
with one-click restore (`z`).

## Quarto outline, prose word count and risk flags

When you diff a `.qmd`, `.Rmd`, `.md` or `.tex` manuscript, worddiff
adds three document-aware aids automatically:

- **Prose word count**: the status bar reports prose-only word counts
  and deltas, ignoring YAML headers, code chunks, inline code and HTML
  comments.
- **Section outline (`o`)**: a clickable strip of document headings
  across the top shows how many changes and high-risk flags sit in each
  section.
- **Risk flags (`r` / `R`)**: inline chips and the **Risks** panel flag
  missing citations against `.bib` files, broken cross-references,
  executable code-chunk edits, inline `` `r …` `` expressions replaced
  with hardcoded values, YAML execution/bibliography changes, equation
  sign flips (with a rendered preview modal), pipe-table edits, missing
  or updated figures, and broken footnotes, callouts or shortcodes.

Changed figure files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`)
open in a **Side by side** or **Swipe** visual diff, and `.docx` Word
drafts are converted on the fly when `pandoc` is installed.

## Read a change three ways

The buttons above each diff switch between three views:

- **Split**: both versions side by side.
- **Unified**: one column, with removed lines above added ones.
- **Track changes**: a reading view for prose, with deletions struck
  through and insertions underlined.

Here is the same change in the track-changes view:

``` r

diff_texts(old, new, filename = "chapter.qmd", view = "track", height = 200)
```

Press `u` to cycle through the three views.

## Check what a change means

A small edit can reverse what a sentence claims. worddiff marks changed
sentences whose meaning may have moved, with a purple badge beside the
line:

``` r

draft <- "Rent caps did not reduce turnover, and the effect may be small (p > .05)."
edited <- "Rent caps reduced turnover, and the effect is small (p < .05)."
diff_texts(draft, edited, filename = "chapter.qmd", height = 200)
```

Click the badge—or click directly on the highlighted words—to see why:
the negation went, the hedge “may” went, and the comparison sign turned
round. Press `m` and `M` to step through every badge. This helps most
when you check edits made by someone else, including an AI assistant.

These checks are rules that look for exact words, so they also work in
this document and in saved HTML files. In the viewer that
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
opens, you can add a small model that reads each changed sentence both
ways and catches rewordings the rules miss. It runs on your computer and
your text is never sent anywhere; see
[`?meaning_model_download`](https://benmarwick.github.io/worddiff/reference/meaning-model.md).
Treat both as hints to check, not verdicts.

## Share what you found

[`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md)
writes a diff to a single HTML file that opens in any browser, without
R, so you can send it to a supervisor or co-author:

``` r

out <- tempfile(fileext = ".html")
diff_save(diff_texts(old, new, filename = "chapter.qmd"), out)
```

In the viewer, the **Save HTML** button does the same.

## Where next

- [Review AI and co-author
  edits](https://benmarwick.github.io/worddiff/articles/review-edits.html):
  set a checkpoint, step through changed files, keep or undo per change,
  use the full Quarto risk suite and visual image diffs, export a review
  record, and compare co-author branches in the three-way view.
- [Share and embed
  diffs](https://benmarwick.github.io/worddiff/articles/share-and-embed.html):
  save standalone offline HTML files and embed diffs in Quarto documents
  and Shiny apps.
- [Refs, views and
  keys](https://benmarwick.github.io/worddiff/articles/refs-views-keys.html):
  every way to name a version, every risk flag, Positron keybindings and
  every keyboard shortcut.
- [Diffs for
  prose](https://benmarwick.github.io/worddiff/articles/diffs-for-prose.html):
  why line diffs fail for writing, prose-only word counts, rendered math
  previews, moved text and local meaning checks (including optional
  WebGPU).
