# worddiff

See exactly which words changed in a file, between any two points in its
git history, without leaving RStudio or Positron.

![Split view of a Quarto chapter: last commit against the working
tree](reference/figures/split.png)

Split view of a Quarto chapter: last commit against the working tree

worddiff shows every line of both versions side by side. Changed lines
are tinted, and the words that changed inside them are highlighted, so a
one-line paragraph that gained four words shows those four words, not a
whole red line and a whole green line. It is built for the files R users
write: `.R`, `.qmd`, `.Rmd`, `.md`, `.yml`, `.bib` and `.tex` (with
syntax colouring for each), plus visual diffs for figure images and
optional `.docx` diffs when pandoc is installed.

## Install

``` r

# install.packages("pak")
pak::pak("benmarwick/worddiff")
```

You need git on your PATH. worddiff only reads from git: it never
stages, commits or checks out.

## Use

In RStudio, open a file in a git repository and choose **Addins \> Word
diff (git)**. The viewer opens on that file, comparing its last commit
with what is on disk (or with your unsaved edits). Pick any file and any
two versions from the dropdowns at the top.

From the console:

``` r

library(worddiff)
word_diff()                                     # the active file
word_diff("analysis/paper.qmd", three_way = TRUE)
diff_refs("R/fit.R", base = "HEAD~3")           # a widget, no app
diff_save(diff_refs("paper.qmd"), "paper-diff.html")   # one file to share
```

Before you or an AI assistant edit a project, set a checkpoint. It
snapshots every file without committing anything, so you can review the
edits afterwards:

``` r

checkpoint()                                    # before the edits
checkpoint_files()                              # which files changed since
word_diff("paper.qmd", base = "CHECKPOINT")     # what changed in one of them
```

In the viewer, step through changes with **Keep** (`a`) and **Undo**
(`x`, with one-click restore via `z`), spot **Moved text** blocks, mute
formatting-only edits with **Hide cosmetic** (`f`), track progress and
export a Markdown or JSON audit record from **Review**, or expand the
viewer with **Full screen** and **Pop out**.

In Positron (which has no Addins menu), install the companion extension
from
[`positron-extension/`](https://github.com/benmarwick/worddiff/tree/main/positron-extension)
(or download the `.vsix` from the [GitHub
Releases](https://github.com/benmarwick/worddiff/releases) page and run
`positron --install-extension worddiff-positron-0.1.0.vsix`). It adds an
editor-toolbar **Diff Active File** button, `Ctrl+Alt+D` / `Cmd+Alt+D`
shortcut, Command Palette & right-click actions (diff, diff against
checkpoint, three-way diff, set/remove checkpoint, export HTML), and a
live checkpoint indicator in the status bar. Without the extension, run
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
from the console or bind it in `keybindings.json`:

``` json
{
  "key": "ctrl+alt+d",
  "command": "workbench.action.executeCode.console",
  "when": "editorTextFocus",
  "args": { "langId": "r", "code": "worddiff::word_diff()", "focus": false }
}
```

### Quarto and academic document diff suite

For `.qmd`, `.Rmd`, `.md` and `.tex` manuscripts, worddiff adds
document-aware navigation and checks directly inside the diff:

- **Prose word count**: the status bar reports prose-only word counts
  and deltas, skipping YAML headers, code chunks, inline code, HTML
  comments and div fences.
- **Section outline (`o`)**: a clickable strip of document headings with
  change counts and high-risk badges for quick navigation across long
  chapters.
- **Risk flags (`r` / `R`)**: inline badges and a filterable **Risks**
  panel (`All` / `High only`) catch missing citations against `.bib`
  files, broken cross-references or removed labels, executable
  code-chunk and option edits, inline `` `r ...` `` expressions replaced
  with hardcoded values, YAML execution or bibliography changes,
  equation sign/relation flips (with a rendered math preview modal),
  pipe-table structure or cell edits, figure caption/path edits and
  missing local images (with an inline figure comparison modal), and
  broken footnotes, callouts or Quarto shortcodes.
- **Visual image diffs**: changed `.png`, `.jpg`, `.jpeg`, `.gif`,
  `.webp` and `.svg` files open in a **Side by side** or interactive
  **Swipe** comparison.

![Quarto diff showing the section outline, prose word count, risk flags
and rendered math preview](reference/figures/quarto-suite.png)

Quarto diff showing the section outline, prose word count, risk flags
and rendered math preview

![Visual swipe image diff comparing two versions of a
figure](reference/figures/image-swipe.png)

Visual swipe image diff comparing two versions of a figure

### Three views of the same change

- **Split**: both versions side by side, every line aligned.
- **Unified**: one column, removed lines above added lines.
- **Track changes**: a reading view for prose, with deletions struck
  through and insertions underlined, as in a word processor’s review
  mode.

![Track-changes view](reference/figures/track.png)

Track-changes view

### Three-way

Switch on **Three-way** to compare two versions (yours and a co-author’s
branch, say) against their common ancestor. Edits that collide are
marked in amber. During a merge, a conflicted file opens on the merge
stages.

![Three-way view with two conflicts](reference/figures/three-way.png)

Three-way view with two conflicts

### Meaning checks

A purple badge marks a changed sentence whose meaning may have moved: a
negation added or dropped, an opposite word (*increase* and *decrease*),
a reversed comparison sign, a hedge removed (*may*, *suggests*), an
association turned into a cause, a wider quantifier (*some* to *all*),
or a changed number. Click a badge—or click directly on the highlighted
words in the diff—to see why, and press `m` to step through them. This
is meant for checking edits by a co-author or an AI assistant.

![Meaning popover showing rule and local NLI model explanations on a
changed sentence](reference/figures/meaning-popover.png)

Meaning popover showing rule and local NLI model explanations on a
changed sentence

In the viewer, an optional small model (nli-deberta-v3-xsmall) reads
each changed pair of sentences both ways and catches rewordings the
rules miss. It runs on your computer with Transformers.js v4 (WASM by
default, with optional WebGPU acceleration via
`meaning_model_download(webgpu = TRUE)`), so your text is never sent
anywhere. Download it once (about 125 MB) from the viewer’s *Meaning*
panel, or with
[`meaning_model_download()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md).
Both stages are hints to check, not verdicts.

![Meaning checks panel summarising all flagged sentences and local
WebGPU model status](reference/figures/meaning-panel.png)

Meaning checks panel summarising all flagged sentences and local WebGPU
model status

### Keys

| Key | Action |
|----|----|
| `n` / `p` (`j` / `k`) | Next / previous change |
| `Alt+Down` / `Alt+Up` | Next / previous changed file ([`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)) |
| `a` | Keep (mark reviewed) or unmark the current change |
| `x` / `z` | Undo current change on disk / undo last revert ([`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)) |
| `m` / `M` | Next / previous meaning check |
| `r` / `R` | Next / previous risk flag |
| `o` | Show or hide section outline |
| `f` | Hide or show cosmetic changes |
| `u` | Split, unified, track changes |
| `s` | Swap the two sides |
| `[` `]` | Move Base back / forward one commit |
| `{` `}` | Move Compare back / forward one commit |
| `w` | Wrap long lines |
| `i` | Ignore whitespace |
| `c` | Colour-blind palette (blue and orange) |
| `d` | Light, dark or automatic theme |
| `?` | All keys |
| `Esc` | Close |

Double-click a line in the working-tree pane to jump to it in the
editor. Hover over removed text to copy it, or restore it at the cursor.

## How it works

R reads file versions from git (`git log --follow`, `git cat-file`),
embeds changed images as base64 data URIs (and converts `.docx` drafts
via `pandoc` when installed), and sends the payload to the browser. A
small JavaScript engine in the package does the rest: a Myers line diff,
pairing of rewritten lines by similarity, a word diff inside each pair,
three-way alignment against the common ancestor, sentence-level meaning
rules, Quarto/LaTeX risk checks, prose word counts, section outline,
math rendering, and syntax colouring. There are no third-party
JavaScript dependencies and no build step. The optional meaning model is
downloaded separately, served to the viewer from your user cache folder,
and run in a background worker.

## Licence

MIT, copyright Ben Marwick.
