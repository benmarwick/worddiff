# Diffs for prose

``` r

library(worddiff)
```

Standard git diffs were designed for source code where one statement
sits on one short line. In Quarto, R Markdown and LaTeX manuscripts, a
paragraph is either one long line or hard-wrapped across several lines.
Editing two words produces a wall of red and green where the real change
is buried in noise.

This article explains how worddiff turns a raw git history into a diff
you can actually read and audit.

## From lines to words

Inside the browser, worddiff runs a small plain-JavaScript pipeline with
no external dependencies:

1.  **Myers line diff**: finds a minimal line-level edit script between
    the old and new versions, matching every unchanged line verbatim.
2.  **Blank-gap merging and line pairing**: changes separated only by
    blank lines are grouped into one block, and lines inside the block
    are paired by token similarity (Dice coefficient) so rewritten lines
    sit directly opposite their earlier versions instead of appearing as
    unrelated deletions and insertions.
3.  **Language-aware word diff**: each paired line is tokenized into
    words, numbers, punctuation and multi-character operators (`<-`,
    `|>`, `%in%`, `<=`). A second Myers pass highlights only the tokens
    that actually moved, suppressing noisy single-word matches when two
    lines share less than 20% of their tokens.

``` r

diff_texts(
  "fit <- lm(y ~ x, data = sites) # We sampled 40 sites in 2019.",
  "fit <- lm(y ~ x + slope, data = sites) # We sampled 42 sites in 2019.",
  filename = "fit.R",
  height = 170
)
```

## Prose-only word counts

A raw word count on a Quarto or LaTeX file counts YAML keys, chunk code,
URLs and command names alongside your prose. In `.qmd`, `.Rmd`, `.md`
and `.tex` diffs, `worddiff-quarto.js` computes a **prose-only word
count and delta** shown in the status bar (`Prose: 103 → 112 (+9)`):

- In Quarto and Markdown, it skips YAML front matter, fenced code
  blocks, inline code spans, display math blocks (`$$ ... $$`,
  `\[...\]`, `\begin{equation}`/`align`), HTML comments, Quarto div
  fences (`:::`), shortcodes (`{{< ... >}}`), attribute blocks
  (`{#sec-id .unnumbered}`), footnote markers, link reference
  definitions and Markdown link URLs (keeping the visible link text).
- In LaTeX, it skips `%` comments, verbatim/code and display-math
  environments, `\newcommand` / `\DeclareMathOperator` definitions,
  preamble and citation/label commands while counting prose words inside
  the text and section titles.

## Moved text and cosmetic noise

Two structural heuristics run on top of the block list in two-way diffs:

- **Moved-text detection** compares deleted and inserted line runs
  across different blocks. Runs whose whitespace-normalized text matches
  verbatim—or reaches at least 85% token similarity—are paired as a move
  (`Moved to / Moved from line N`) instead of looking like deleted and
  newly written prose.
- **Cosmetic classification** checks whether a block changes only blank
  lines, spacing, hard line-wrapping or typographic quotes and dashes
  (`"` vs `“`, `--` vs `–`). Toggling **Hide cosmetic** (`f`) mutes
  those blocks into calm context text without removing lines or breaking
  line-number continuity.

## Rendered math equation preview

Raw LaTeX diffs are hard to read when an equation gains a fraction or
flips a sign. Whenever an inline or display math expression (`$...$`,
`$$...$$`, `\[...\]` or `\begin{equation}`/`align`) changes, worddiff
flags the block and offers a clickable preview chip. Clicking it opens a
side-by-side **Before / After** modal rendered by a zero-dependency
LaTeX-to-HTML formatter built into `worddiff-quarto.js` (supporting
fractions, roots, superscripts/subscripts, Greek letters, accents,
operators and aligned lines), with the raw TeX shown underneath—no
MathJax or KaTeX download required.

## How meaning checks work

Syntax and word diffs tell you *which words* changed; meaning checks
hint at *whether the claim changed*.

### Stage 1: Exact-word rules (always on)

First, worddiff builds a **prose mask** that skips YAML front matter,
code chunks, chunk options, display math blocks (`$$ ... $$`, `\[...\]`,
`\begin{equation}`/`align`), LaTeX `verbatim` environments, HTML
comments and commented-out R code. Prose lines are joined across hard
wraps and split into sentences, paired across each changed block, and
checked by deterministic rules for:

- negation flips (`not`, `never`, `no`, `-n't`, ignoring idioms like
  *not only* and *no doubt*),
- opposite word pairs (*increase* / *decrease*, *confirm* / *refute*),
- reversed comparison signs (`<` vs `>`),
- hedges and boosters (*may*, *suggests* vs *clearly*, *proves*),
- association vs causation (*associated with* vs *causes*),
- quantifier scope (*some* vs *all*, *few* vs *most*), and
- edited numbers.

Because these rules are pure JavaScript, they run instantly in
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md),
[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md),
knitted Quarto documents and saved HTML files. Click either the purple
badge in the gutter **or directly on the highlighted trigger words or
changed sentence** in the diff to open the explanation popover without
moving your eyes back to the margin.

### Stage 2: Optional local entailment model (Transformers.js v4 & WebGPU)

Exact-word rules miss paraphrases and subtle rewordings (“tenants moved
out less often” vs “turnover fell”). In the interactive
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
gadget, you can optionally download a small natural-language inference
model (`Xenova/nli-deberta-v3-xsmall`, ~125 MB for the default quantized
WASM weights) into
[`meaning_model_dir()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
with
[`meaning_model_download()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md).

When enabled, the model runs locally inside a Web Worker via
**Transformers.js v4** and ONNX Runtime Web—**no text ever leaves your
computer**. On machines with a WebGPU-capable browser and GPU, you can
also download optional WebGPU weights:

``` r

meaning_model_download(webgpu = TRUE)    # fp16 weights (Apple Silicon, RTX 20+)
meaning_model_download(webgpu = "q4")    # q4 weights (all WebGPU GPUs)
meaning_model_download(webgpu = "fp32")  # full-precision weights (all WebGPU GPUs)
```

If WebGPU is unavailable or fails its self-check on a given machine, the
worker falls back automatically to the local WASM (`q8`) weights. For
every changed sentence pair $`(A, B)`$, the model scores both
directions:

- $`A \Rightarrow B`$ and $`B \Rightarrow A`$: **same meaning**
  (paraphrase),
- $`B \Rightarrow A`$ only: **stronger claim**,
- $`A \Rightarrow B`$ only: **weaker claim**,
- contradiction in either direction: **meaning flipped**.

Before reporting any scores, the worker runs a built-in self-check on
fixed test pairs; if the check fails, model verdicts are hidden and the
viewer falls back cleanly to the rules. Both stages are designed as
hints to verify, never verdicts.

## How checkpoints stay out of git’s way

[`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
never touches your current branch, `HEAD`, the git index or any file on
disk. Instead, R builds a snapshot in four low-level git steps:

1.  Creates a temporary index file (`GIT_INDEX_FILE`) seeded from `HEAD`
    (when one exists).
2.  Runs `git add -A` against that temporary index, capturing tracked
    and untracked non-ignored files.
3.  Writes a tree (`git write-tree`) and commit object
    (`git commit-tree`) under a fixed `worddiff` identity, so it works
    even in brand-new repositories with no commits or git user identity
    configured.
4.  Points `refs/worddiff/checkpoint` at that commit with
    `--create-reflog`.

Because `refs/worddiff/*` sits outside `refs/heads/*` and `refs/tags/*`,
checkpoints never clutter `git log` or get pushed to remotes, and `git`
reads them through the exact same `git cat-file` path as any ordinary
commit.
