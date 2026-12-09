# Share and embed diffs

``` r

library(worddiff)
```

worddiff diffs are standard htmlwidgets with no external JavaScript
dependencies, so they travel cleanly into standalone HTML files, Quarto
or R Markdown documents, and Shiny apps.

## Save a single HTML file to share

[`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md)
bundles the diff data, CSS and all plain-JavaScript modules (including
`worddiff-quarto.js`) into one self-contained HTML file that opens
offline in any browser without R:

``` r

old <- c("We sampled 40 sites in 2019.", "Density declines with elevation.")
new <- c("We sampled 42 sites in 2019 and 2020.", "Density declines with slope.")
w <- diff_texts(old, new, filename = "chapter.qmd")

out <- tempfile(fileext = ".html")
diff_save(w, out, title = "Chapter revision")
file.size(out)
#> [1] 317694
unlink(out)
```

In the interactive
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
viewer, the **Save HTML** button writes the current comparison the same
way.

What travels inside the saved file:

- Split, unified and track-changes views, wrap, ignore-whitespace,
  colour-blind palette, theme switching and keyboard navigation.
- Meaning-check **rules** (with clickable trigger words), moved-text
  links, and **Hide cosmetic** (`f`) filtering.
- The Quarto document helpers from `worddiff-quarto.js` and
  `worddiff-risk.js`: **prose-only word count and delta**, clickable
  **section outline** (`o`), **rendered math equation preview**, the
  full **risk-flag suite** (with the `.bib` keys, missing-image status
  and figure previews captured when the diff was built), and **Side by
  side / Swipe** visual image diffs.
- The optional local NLI meaning **model** does not travel in the
  file—it runs only inside
  [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md).

## Embed in Quarto and R Markdown

Print the widget returned by
[`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
or
[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
inside any R chunk. Pass display defaults directly when a particular
view or height suits the narrative:

``` r

diff_texts(
  old, new,
  filename = "chapter.qmd",
  labels = c("Submitted", "Revised"),
  view = "track",
  wrap = TRUE,
  theme = "auto",
  height = 200
)
```

Key arguments shared by
[`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
and
[`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md):

| Argument | Purpose |
|----|----|
| `filename` | Controls syntax colouring and whether prose rules (meaning, risks) run |
| `view` | `"split"`, `"unified"` or `"track"` (`NULL` remembers the viewer’s choice) |
| `wrap` | Wrap long lines (`NULL` wraps prose files and leaves code unwrapped) |
| `ignore_whitespace` | Treat spacing-only differences as equal |
| `theme` | `"auto"` (follows reader’s OS in knitted docs), `"light"` or `"dark"` |
| `meaning` | Show meaning-check rules (`TRUE` by default) |
| `height`, `width` | Widget dimensions passed to [`htmlwidgets::createWidget()`](https://rdrr.io/pkg/htmlwidgets/man/createWidget.html) |

When several diffs appear on the same page, keyboard shortcuts (`n`,
`p`, `u`, `o`, `m`, `r`, `f`) go only to the widget you last clicked or
focused.

## Embed in a Shiny app

Use
[`worddiffOutput()`](https://benmarwick.github.io/worddiff/reference/worddiff-shiny.md)
in the UI and
[`renderWorddiff()`](https://benmarwick.github.io/worddiff/reference/worddiff-shiny.md)
in the server:

``` r

library(shiny)
library(worddiff)

ui <- fluidPage(
  worddiffOutput("diff", height = "600px")
)

server <- function(input, output, session) {
  output$diff <- renderWorddiff({
    diff_refs("analysis/paper.qmd", base = "HEAD~1", compare = "WORKTREE")
  })

  observeEvent(input$diff_jump, {
    message("Clicked line ", input$diff_jump$line, " in ", input$diff_jump$path)
  })
}

shinyApp(ui, server)
```

Inside Shiny, the widget emits structured interaction events prefixed
with its output id (`<id>_...`):

- `<id>_pick`: user clicked or dragged a commit on the history strip
  (`side`, `ref`)
- `<id>_swap`: user pressed `s` or clicked **Swap**
- `<id>_jump`: user double-clicked a line on an editable pane (`path`,
  `line`)
- `<id>_restore`: user clicked **Restore** on removed text (`text`)
- `<id>_undo_block`: user clicked **Undo** (`x`) on a change block
- `<id>_undo_revert`: user pressed `z` to undo the last disk revert
- `<id>_review_state`: live per-file counts of kept blocks, risk flags
  and meaning checks
- `<id>_meaning_download`: user requested downloading the optional
  meaning model
- `<id>_close`: user pressed `Esc`
