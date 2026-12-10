worddiff_widget <- function(x, width = NULL, height = NULL, elementId = NULL) {
  htmlwidgets::createWidget(
    name = "worddiff", x = x, width = width, height = height, package = "worddiff",
    elementId = elementId,
    sizingPolicy = htmlwidgets::sizingPolicy(
      defaultWidth = "100%", defaultHeight = 600,
      viewer.fill = TRUE, viewer.padding = 0,
      browser.fill = TRUE, browser.padding = 0,
      knitr.figure = FALSE, knitr.defaultWidth = "100%", knitr.defaultHeight = 600
    )
  )
}

#' Word-level diff of two (or three) texts
#'
#' Shows every line of both versions side by side, with changed lines tinted
#' and changed words highlighted. Supply `base` as well to get a three-way
#' view (mine, base, theirs) with conflicting edits marked.
#'
#' @param old,new Character vectors (lines, or one string) or `NULL` for a
#'   file that does not exist in that version. With `base`, `old` is shown as
#'   *Mine* on the left and `new` as *Theirs* on the right.
#' @param base Optional common ancestor for a three-way view.
#' @param filename Used to choose syntax colouring (`.R`, `.qmd`, `.Rmd`,
#'   `.md`, `.yml`, `.bib`, `.tex`) and to enable document helpers (prose word
#'   counts, section outline, meaning rules and Quarto/LaTeX risk flags).
#' @param labels Pane titles: two for a two-way view, three (mine, base,
#'   theirs) for a three-way view.
#' @param view `"split"`, `"unified"` or `"track"` (track changes). `NULL`
#'   remembers the viewer's last choice.
#' @param wrap Wrap long lines? `NULL` wraps prose files and not code.
#' @param ignore_whitespace Treat lines that differ only in spacing as equal.
#' @param theme `"auto"`, `"light"` or `"dark"`. `NULL` follows the IDE, or the reader's system setting in a knitted document.
#' @param meaning Show meaning checks on changed sentences (see
#'   [meaning-model])? The reader can still switch them on or off.
#' @param width,height Widget size, passed to [htmlwidgets::createWidget()].
#' @return An htmlwidget. Print it to view it; save it with [diff_save()].
#' @examples
#' old <- c("We sampled 40 sites in 2019.", "Density declines with elevation.")
#' new <- c("We sampled 42 sites in 2019 and 2020.", "Density declines with elevation.")
#' diff_texts(old, new, filename = "chapter.qmd")
#' @export
diff_texts <- function(old, new, base = NULL, filename = "file.txt", labels = NULL,
                       view = NULL, wrap = NULL, ignore_whitespace = FALSE,
                       theme = NULL, meaning = TRUE, width = NULL, height = NULL) {
  pane <- function(text, label) list(text = as_text(text), label = label, sublabel = "")
  if (is.null(base)) {
    labels <- labels %||% c("Old", "New")
    panes <- list(pane(old, labels[1]), pane(new, labels[2]))
    x <- make_payload("two", panes, filename, view = view, wrap = wrap,
                      ignore_whitespace = ignore_whitespace, theme = theme, meaning = meaning)
  } else {
    labels <- labels %||% c("Mine", "Base", "Theirs")
    panes <- list(pane(old, labels[1]), pane(base, labels[2]), pane(new, labels[3]))
    x <- make_payload("three", panes, filename, wrap = wrap,
                      ignore_whitespace = ignore_whitespace, theme = theme, meaning = meaning)
  }
  worddiff_widget(x, width, height)
}

#' Word-level diff of a file between two points in its git history
#'
#' A non-interactive version of [word_diff()]: returns the diff as a widget,
#' for printing, saving with [diff_save()], or embedding in a Quarto
#' document.
#'
#' Refs can be commits, branches or tags, or `"WORKTREE"` (the file on
#' disk), `"INDEX"` (staged), `"CHECKPOINT"` (the snapshot taken by
#' [checkpoint()]), or `":1"`, `":2"`, `":3"` (merge stages). For `.qmd`,
#' `.Rmd`, `.md` and `.tex` files, `diff_refs()` also discovers repository
#' `.bib` files and local figure assets for citation, cross-reference and
#' figure risk checks (including inline image previews). Changed image files
#' (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) render in a visual
#' *Side by side* / *Swipe* diff, and `.docx` files are converted via `pandoc`
#' when available.
#'
#' @param file Path to the file.
#' @param base Ref shown on the left. Defaults to the last commit that
#'   touched the file. In a three-way view, the common ancestor (default: the
#'   merge base of `compare` and `theirs`).
#' @param compare Ref shown on the right; *Mine* in a three-way view.
#' @param theirs Optional third ref for a three-way view.
#' @param repo Repository path. Defaults to the one containing `file`.
#' @inheritParams diff_texts
#' @return An htmlwidget.
#' @examples
#' if (nzchar(Sys.which("git"))) {
#'   dir <- tempfile("worddiff-diff-refs-")
#'   dir.create(dir)
#'   system2("git", c("-C", shQuote(dir), "init", "-q"))
#'   f <- file.path(dir, "paper.qmd")
#'   writeLines("We sampled 40 sites.", f)
#'   system2("git", c("-C", shQuote(dir), "add", "paper.qmd"))
#'   system2("git", c("-C", shQuote(dir), "-c", "user.name=Example",
#'                    "-c", "user.email=example@localhost",
#'                    "commit", "-q", "-m", "Initial"))
#'   writeLines("We sampled 42 sites.", f)
#'   diff_refs(f)
#'   unlink(dir, recursive = TRUE)
#' }
#' @export
diff_refs <- function(file, base = NULL, compare = "WORKTREE", theirs = NULL, repo = NULL,
                      view = NULL, wrap = NULL, ignore_whitespace = FALSE, theme = NULL,
                      meaning = TRUE, width = NULL, height = NULL) {
  repo <- git_root(repo %||% dirname(normalizePath(file, mustWork = FALSE)))
  need_checkpoint(list(base, compare, theirs), repo)
  rel <- rel_path(file, repo)
  cm <- git_commits(rel, repo)
  if (is.null(theirs)) {
    base <- base %||% (if (nrow(cm)) cm$sha[1] else "INDEX")
    panes <- list(pane_for_ref(base, rel, repo, cm), pane_for_ref(compare, rel, repo, cm))
    doc_text <- panes[[2]]$text %||% panes[[1]]$text
    bib <- bib_keys_for_file(rel, repo, doc_text)
    assets <- doc_assets_for_file(rel, repo, doc_text,
                                  base_text = panes[[1]]$text,
                                  base_ref = base, compare_ref = compare)
    x <- make_payload("two", panes, rel, view = view, wrap = wrap,
                      ignore_whitespace = ignore_whitespace, theme = theme, meaning = meaning,
                      bib = bib, assets = assets)
  } else {
    if (is.null(base)) {
      mine_commit <- if (compare %in% SPECIAL_REFS) "HEAD" else compare
      base <- git_merge_base(mine_commit, theirs, repo)
      if (is.na(base)) stop("No common ancestor between ", compare, " and ", theirs, ".", call. = FALSE)
    }
    panes <- list(pane_for_ref(compare, rel, repo, cm), pane_for_ref(base, rel, repo, cm),
                  pane_for_ref(theirs, rel, repo, cm))
    doc_text <- panes[[1]]$text %||% panes[[2]]$text
    bib <- bib_keys_for_file(rel, repo, doc_text)
    assets <- doc_assets_for_file(rel, repo, doc_text,
                                  base_text = panes[[2]]$text,
                                  base_ref = base, compare_ref = compare)
    x <- make_payload("three", panes, rel, wrap = wrap,
                      ignore_whitespace = ignore_whitespace, theme = theme, meaning = meaning,
                      bib = bib, assets = assets)
  }
  worddiff_widget(x, width, height)
}

#' Shiny bindings for worddiff
#'
#' Use `worddiffOutput()` and `renderWorddiff()` to show a diff in a Shiny
#' app. The widget reports interactions as inputs named after the output id:
#' `<id>_pick` (a commit chosen on the history strip), `<id>_swap`,
#' `<id>_jump` (double-click on a working-tree line), `<id>_restore`,
#' `<id>_undo_block` (revert one change on disk), `<id>_undo_revert` (restore
#' the last undone change), `<id>_review_state` (live per-file review progress),
#' `<id>_close` and `<id>_meaning_download` (the
#' reader asked for the meaning model; see [meaning-model]).
#'
#' @param outputId Output variable to read from.
#' @param width,height A valid CSS unit.
#' @param expr An expression that returns a worddiff widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Is `expr` a quoted expression?
#' @return An output element, or a render function.
#' @name worddiff-shiny
#' @export
worddiffOutput <- function(outputId, width = "100%", height = "600px") {
  htmlwidgets::shinyWidgetOutput(outputId, "worddiff", width, height, package = "worddiff",
                                 fill = TRUE)
}

#' @rdname worddiff-shiny
#' @export
renderWorddiff <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) expr <- substitute(expr)
  htmlwidgets::shinyRenderWidget(expr, worddiffOutput, env, quoted = TRUE)
}

#' Save a diff as one self-contained HTML file
#'
#' The file opens in any browser without R, so it can be emailed to a
#' supervisor or co-author. Keyboard navigation, view switching, copying,
#' moved-text links, *Hide cosmetic*, meaning-check rules, prose-only word
#' counts, section outline, rendered math previews, risk flags (with `.bib`
#' keys and figure previews captured at build time) and visual image diffs all
#' work offline; the optional local meaning model runs only inside
#' [word_diff()] and does not travel with the file.
#'
#' @param x A widget from [diff_refs()] or [diff_texts()].
#' @param file Path of the HTML file to write.
#' @param title Page title. Defaults to the file name being compared.
#' @return `file`, invisibly.
#' @examples
#' out <- tempfile(fileext = ".html")
#' diff_save(diff_texts("a b c", "a B c"), out)
#' unlink(out)
#' @export
diff_save <- function(x, file, title = NULL) {
  if (!inherits(x, "worddiff")) stop("`x` must be a worddiff widget.", call. = FALSE)
  x$x$meaning <- NULL                     # a saved page runs the meaning rules, not the model
  lib <- system.file("htmlwidgets", "lib", "worddiff", package = "worddiff")
  read <- function(f) paste(readLines(file.path(lib, f), encoding = "UTF-8", warn = FALSE), collapse = "\n")
  json <- jsonlite::toJSON(x$x, auto_unbox = TRUE, null = "null", na = "null", digits = NA)
  json <- gsub("</", "<\\/", json, fixed = TRUE)
  title <- title %||% paste("Diff of", x$x$filename)
  html <- paste0(
    "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
    "<title>", htmltools::htmlEscape(title), "</title>",
    "<style>html,body{height:100%;margin:0}#wd{height:100vh}</style>",
    "<style>", read("worddiff.css"), "</style></head><body><div id=\"wd\"></div>",
    "<script>", read("worddiff-engine.js"), "</script>",
    "<script>", read("worddiff-highlight.js"), "</script>",
    "<script>", read("worddiff-meaning.js"), "</script>",
    "<script>", read("worddiff-risk.js"), "</script>",
    "<script>", read("worddiff-quarto.js"), "</script>",
    "<script>", read("worddiff-view.js"), "</script>",
    "<script type=\"application/json\" id=\"wd-data\">", json, "</script>",
    "<script>Worddiff.render(document.getElementById('wd'), ",
    "JSON.parse(document.getElementById('wd-data').textContent));</script>",
    "</body></html>\n")
  con <- file(file, open = "wb")
  on.exit(close(con), add = TRUE)
  writeBin(charToRaw(enc2utf8(html)), con)
  invisible(file)
}
