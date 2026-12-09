# Shiny bindings for worddiff

Use `worddiffOutput()` and `renderWorddiff()` to show a diff in a Shiny
app. The widget reports interactions as inputs named after the output
id: `<id>_pick` (a commit chosen on the history strip), `<id>_swap`,
`<id>_jump` (double-click on a working-tree line), `<id>_restore`,
`<id>_undo_block` (revert one change on disk), `<id>_undo_revert`
(restore the last undone change), `<id>_review_state` (live per-file
review progress), `<id>_close` and `<id>_meaning_download` (the reader
asked for the meaning model; see
[meaning-model](https://benmarwick.github.io/worddiff/reference/meaning-model.md)).

## Usage

``` r
worddiffOutput(outputId, width = "100%", height = "600px")

renderWorddiff(expr, env = parent.frame(), quoted = FALSE)
```

## Arguments

- outputId:

  Output variable to read from.

- width, height:

  A valid CSS unit.

- expr:

  An expression that returns a worddiff widget.

- env:

  The environment in which to evaluate `expr`.

- quoted:

  Is `expr` a quoted expression?

## Value

An output element, or a render function.
