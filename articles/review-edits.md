# Review AI and co-author edits

``` r

library(worddiff)
```

When an AI assistant or a co-author edits a manuscript, you rarely want
to read a raw line diff and guess whether a citation was invented, a
paragraph moved, or a claim quietly flipped. This guide shows two
workflows: reviewing a batch of edits against a checkpoint, and
reconciling a co-author’s branch with the three-way view.

## 1. Review AI edits against a checkpoint

Before you ask an AI assistant to edit your project, snapshot the
working tree:

``` r

checkpoint("before Claude copy-edit")
```

[`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
captures every tracked and untracked (non-ignored) file under
`refs/worddiff/checkpoint` without committing, staging or touching any
file on disk. In RStudio you can also trigger **Addins \> Set a worddiff
checkpoint**.

After the edits finish, inspect what changed:

``` r

checkpoint_files()
word_diff(base = "CHECKPOINT")
```

Opening `word_diff(base = "CHECKPOINT")` opens the **Changed** bar
across the top of the viewer, listing every added (`A`), modified (`M`),
deleted (`D`) and renamed (`R`) file since the checkpoint. Switching
files keeps `Checkpoint` on the left so you can step straight through
the whole batch with **Prev** and **Next**.

Commits in git history that were authored or co-authored by AI
assistants (detected from trailers such as `Co-Authored-By`, bot
accounts, or generation footers) also carry a subtle **AI** badge in the
version dropdowns, pane headers and history strip.

### Keep or undo one change at a time

When the right-hand pane is the **Working tree**, hovering over any
change—or stepping to it with `n` and `p`—reveals two inline actions:

- **Keep** (`a`): marks the change as reviewed (`✓ Kept`), dims it,
  updates the progress count in the status bar and marks the file
  reviewed (`✓`) in the *Changed* bar once every substantive change is
  kept.
- **Undo** (`x`): reverts that single change back to the left pane on
  disk (or recreates a deleted file with **Restore file**), preserving
  original CRLF/LF line endings and trailing newlines. Press `z` or
  click **Undo revert** to restore the exact previous bytes on disk.

### Catch citation, cross-reference and code-chunk risks

For Quarto, R Markdown, Markdown and LaTeX files, worddiff automatically
checks each changed block for three high-impact risks:

- **Citations**: added keys are checked against `.bib` files declared in
  YAML front matter, `_quarto.yml`, LaTeX `\bibliography{}` commands or
  the repository; missing keys are flagged in red.
- **Cross-references**: added `@fig-`, `@tbl-`, `@sec-`, `\ref{}` or
  `\@ref()` targets with no matching label in the document—and removed
  labels still referenced elsewhere—are flagged in red.
- **Code chunks**: edits inside executable chunks (`{r}`, `{python}`,
  etc.) are flagged, and changes to execution options such as
  `#| eval: false` are elevated to high severity.

``` r

repo <- file.path(tempdir(), "worddiff-risk-demo")
dir.create(repo, showWarnings = FALSE)
git <- function(...) {
  system2("git", shQuote(c("-C", repo, "-c", "user.name=Demo",
                           "-c", "user.email=demo@example.org", ...)),
          stdout = FALSE, stderr = FALSE)
}
git("init", "-q")
writeLines(c("@article{smith2020,", "  title = {Field sites},", "  year = {2020}", "}"),
           file.path(repo, "refs.bib"))
writeLines(c(
  "---", "title: Study", "bibliography: refs.bib", "---", "",
  "# Methods {#sec-methods}", "",
  "As shown by @smith2020, see @sec-methods.", "",
  "```{r fit-model}", "#| eval: true", "fit <- lm(y ~ x, data = d)", "```"
), file.path(repo, "paper.qmd"))
git("add", ".")
git("commit", "-q", "-m", "Initial draft")

writeLines(c(
  "---", "title: Study", "bibliography: refs.bib", "---", "",
  "# Methods {#sec-methods}", "",
  "As shown by @smith2020 and @hallucinated2025, see @fig-missing.", "",
  "```{r fit-model}", "#| eval: false", "fit <- lm(y ~ x + z, data = d)", "```"
), file.path(repo, "paper.qmd"))

diff_refs(file.path(repo, "paper.qmd"), height = 390)
```

Press `r` and `R` to jump between risk flags, or click **Risks** in the
toolbar to inspect every flag alongside the `.bib` files that were
checked.

### Spot moved text and hide cosmetic noise

AI rewrites frequently move paragraphs or reflow line breaks and curly
quotes. Moved paragraphs are tinted teal with clickable **Moved to /
Moved from line N** jump links instead of plain red/green diffs, and
**Hide cosmetic** (`f`) mutes whitespace, re-wrapping and quote/dash
tweaks while keeping line numbers intact:

``` r

old <- c(
  "# Methods", "",
  "We excavated forty trenches along the river terrace in 2019.", "",
  "## Sampling", "",
  "A sentence wrapped across",
  "two separate lines here.", "",
  "## Results", "",
  "We sampled 40 sites in total."
)
new <- c(
  "# Methods", "",
  "## Sampling", "",
  "A sentence wrapped across two separate lines here.", "",
  "## Results", "",
  "We excavated forty trenches along the river terrace in 2019.", "",
  "We sampled 42 sites in total."
)
diff_texts(old, new, filename = "paper.qmd", height = 380)
```

Click **Hide cosmetic (1)** (or press `f`) in the widget above to mute
the re-wrapped line and focus on the moved paragraph and changed number.

### Export a review record

Click **Review** in the
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
top bar to open the session progress summary—files reviewed, changes
kept and undone, risk flags and meaning checks—add an optional note, and
export a structured **Markdown (`.md`)** or **JSON (`.json`)** audit
record for your pull request or lab notebook.

## 2. Review a co-author’s branch (three-way)

When you and a co-author edit the same file on separate branches, a
two-way diff mixes your edits with theirs. Switch on **Three-way** in
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
(or supply `base` to
[`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
/ `theirs` to
[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md))
to put your version on the left, the common ancestor in the middle and
theirs on the right. Lines where both sides changed the same region
differently are marked in amber:

``` r

ancestor <- c(
  "We sampled 40 sites in 2019.",
  "Elevation ranged from 200 to 1,200 m.",
  "Density declined with elevation."
)
mine <- c(
  "We sampled 42 sites in 2019 and 2020.",
  "Elevation ranged from 200 to 1,200 m.",
  "Density declined sharply with elevation."
)
theirs <- c(
  "We sampled 40 sites in 2019.",
  "Elevation ranged from 200 to 1,400 m.",
  "Density varied weakly with elevation."
)
diff_texts(mine, theirs, base = ancestor, filename = "chapter.qmd", height = 240)
```

During an active git merge, opening a conflicted file in
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
automatically loads the three merge stages (`:1` merge base, `:2` ours
and `:3` theirs).
