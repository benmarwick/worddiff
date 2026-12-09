#' Browse word-level diffs of a file through its git history
#'
#' Opens an interactive viewer. Pick the file and the two versions to
#' compare from the dropdowns at the top; every line of both versions is
#' shown side by side with changed words highlighted. Switch on *Three-way*
#' to compare two versions against their common ancestor, with conflicting
#' edits marked.
#'
#' With no arguments the viewer opens on the file in the active editor tab
#' and compares its last commit with the working tree (or with the unsaved
#' text in the editor). If the file has no uncommitted changes, it shows the
#' most recent commit that changed the file instead. During a merge, the
#' three-way view starts on the merge stages of a conflicted file.
#'
#' The viewer only reads from git: it never stages, commits or checks out.
#' The R console is busy while it is open; press Esc or *Done* to close it.
#'
#' @param file File to compare. Defaults to the active editor tab.
#' @param base,compare,theirs Refs to start on (see [diff_refs()]).
#' @param three_way Start in the three-way view?
#' @param repo Repository path. Defaults to the one containing `file`.
#' @param viewer Where to show the viewer: a large `"dialog"` window (the
#'   default in RStudio), the Viewer `"pane"` (the default in Positron), or
#'   the web `"browser"`.
#' @return `NULL`, invisibly, when the viewer closes.
#' @examples
#' if (interactive()) word_diff("analysis/paper.qmd")
#' @export
word_diff <- function(file = NULL, base = NULL, compare = NULL, theirs = NULL,
                      three_way = !is.null(theirs), repo = NULL,
                      viewer = c("dialog", "pane", "browser")) {
  viewer <- if (missing(viewer) && is_positron()) "pane" else match.arg(viewer)
  file <- file %||% active_file()
  repo <- git_root(repo %||% (if (!is.null(file)) dirname(normalizePath(file, mustWork = FALSE)) else "."))
  need_checkpoint(list(base, compare, theirs), repo)
  prefs <- load_prefs(repo)
  files <- git_files(repo)
  rel <- rel_path(file, repo) %||% prefs$file
  shown <- files[is_supported(files)]
  if (is.null(rel) || !(rel %in% files)) rel <- if (!is.null(prefs$file) && prefs$file %in% files) prefs$file else shown[1]
  if (is.null(rel) || is.na(rel)) stop("No files to compare in ", repo, ".", call. = FALSE)
  if (!(rel %in% shown)) shown <- sort(c(shown, rel))

  theme <- ide_theme()
  ui <- gadget_ui(shown, rel, dark = identical(theme, "dark"), three_way = three_way)
  server <- gadget_server(repo, theme,
                          start = list(file = rel, base = base, compare = compare, theirs = theirs))
  v <- switch(viewer,
              dialog = shiny::dialogViewer("worddiff", width = 1500, height = 950),
              pane = shiny::paneViewer(minHeight = "maximize"),
              browser = shiny::browserViewer())
  shiny::runGadget(ui, server, viewer = v, stopOnCancel = FALSE)
}

#' RStudio addins
#'
#' `word_diff_addin()` opens [word_diff()] on the active file.
#' `word_diff_three_way_addin()` opens it in the three-way view.
#' `checkpoint_addin()` runs [checkpoint()] on the active file's repository.
#' Bind any of them to a key with *Tools > Modify Keyboard Shortcuts*.
#' Positron has no Addins menu; call [word_diff()] or [checkpoint()] from the
#' console there.
#' @return `NULL`, invisibly; `checkpoint_addin()` returns the checkpoint's
#'   commit id, invisibly.
#' @export
word_diff_addin <- function() word_diff()

#' @rdname word_diff_addin
#' @export
word_diff_three_way_addin <- function() word_diff(three_way = TRUE)

# ------------------------------------------------------------------------

select_options <- function() {
  list(
    searchField = list("label", "value"),
    maxOptions = 2000,
    render = I(paste0(
      "{option: function(item, escape) {",
      "  var p = String(item.label).split(' \\u00b7 ');",
      "  if (p.length < 3) return '<div class=\"wdg-opt\"><span class=\"wdg-subj\">' + escape(item.label) + '</span></div>';",
      "  return '<div class=\"wdg-opt\"><span class=\"wdg-sha\">' + escape(p[0]) + '</span><span class=\"wdg-date\">' + escape(p[1]) +",
      "    '</span><span class=\"wdg-subj\">' + escape(p.slice(2).join(' \\u00b7 ')) + '</span></div>';",
      "}, item: function(item, escape) {",
      "  var p = String(item.label).split(' \\u00b7 ');",
      "  if (p.length < 3) return '<div>' + escape(item.label) + '</div>';",
      "  return '<div class=\"wdg-opt\"><span class=\"wdg-sha\">' + escape(p[0]) + '</span><span class=\"wdg-subj\">' + escape(p[2]) + '</span></div>';",
      "}}"))
  )
}

gadget_css <- function() {
  "
  html, body { height: 100%; }
  .wdg-bar { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap;
    padding: 8px 12px 10px; border-bottom: 1px solid var(--bs-border-color); }
  .wdg-field { flex: 1 1 210px; min-width: 170px; }
  .wdg-file { flex: 1.15 1 220px; }
  .wdg-field .shiny-input-container, .wdg-field .form-group { width: 100% !important; margin-bottom: 0; }
  .wdg-field label { font-size: 11.5px; color: var(--bs-secondary-color); margin-bottom: 3px; font-weight: 400; }
  .wdg-bar .selectize-input { min-height: 32px; padding: 5px 10px; font-size: 13px; border-radius: 7px;
    box-shadow: none; white-space: nowrap; overflow: hidden; }
  .wdg-bar .selectize-dropdown { font-size: 13px; }
  .wdg-opt { display: flex; gap: 8px; align-items: baseline; white-space: nowrap; overflow: hidden; }
  .wdg-sha { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-weight: 600; font-size: 12px; }
  .wdg-date { color: var(--bs-secondary-color); font-size: 12px; min-width: 3.8em; }
  .wdg-subj { overflow: hidden; text-overflow: ellipsis; }
  .wdg-bar .btn { height: 32px; padding: 0 12px; font-size: 13px; border-radius: 7px; }
  .wdg-swap { align-self: flex-end; }
  .wdg-theirs { display: none; }
  .wdg-bar.is-three .wdg-theirs { display: block; }
  .wdg-bar.is-three .wdg-swap { display: none; }
  .wdg-bar.is-three .wdg-compare { order: 1; }
  .wdg-bar.is-three .wdg-base { order: 2; }
  .wdg-bar.is-three .wdg-theirs { order: 3; }
  .wdg-actions { order: 9; margin-left: auto; display: flex; gap: 8px; align-items: center; }
  .wdg-actions .form-check { margin: 0 6px 0 0; font-size: 13px; }
  .wdg-main { min-height: 0; }
  "
}

gadget_js <- function() {
  "
  $(document).on('shiny:connected', function() {
    Shiny.addCustomMessageHandler('wdg-mode', function(m) {
      document.querySelector('.wdg-bar').classList.toggle('is-three', !!m.three);
    });
  });
  "
}

gadget_ui <- function(files, selected, dark = FALSE, three_way = FALSE) {
  theme <- bslib::bs_theme(
    version = 5,
    bg = if (dark) "#0f1216" else "#ffffff",
    fg = if (dark) "#e6edf3" else "#1f2328",
    primary = if (dark) "#6d9cff" else "#3b6fd9",
    base_font = bslib::font_collection("system-ui", "-apple-system", "Segoe UI", "Roboto",
                                       "Helvetica Neue", "Arial", "sans-serif"),
    "font-size-base" = "0.875rem"
  )
  sel <- function(id, label, cls, choices = NULL, selected = NULL) {
    htmltools::div(class = paste("wdg-field", cls),
                   shiny::selectizeInput(id, label, choices = choices, selected = selected,
                                         width = "100%", options = select_options()))
  }
  bslib::page_fillable(
    title = "worddiff", theme = theme, padding = 0, gap = 0,
    htmltools::tags$head(htmltools::tags$style(htmltools::HTML(gadget_css())),
                         htmltools::tags$script(htmltools::HTML(gadget_js()))),
    htmltools::div(
      class = paste("wdg-bar", if (three_way) "is-three"),
      sel("file", "File", "wdg-file", choices = files, selected = selected),
      sel("base", if (three_way) "Base (middle)" else "Base (left)", "wdg-base"),
      shiny::actionButton("swap", "Swap", class = "btn-outline-secondary wdg-swap",
                          title = "Swap Base and Compare (s)"),
      sel("compare", if (three_way) "Mine (left)" else "Compare (right)", "wdg-compare"),
      sel("theirs", "Theirs (right)", "wdg-theirs"),
      htmltools::div(
        class = "wdg-actions",
        bslib::input_switch("three", "Three-way", value = three_way),
        shiny::actionButton("save", "Save HTML", class = "btn-outline-secondary",
                            title = "Save this diff as one HTML file to share"),
        shiny::actionButton("done", "Done", class = "btn-primary")
      )
    ),
    bslib::as_fill_carrier(htmltools::div(class = "wdg-main", worddiffOutput("diff", height = "100%")))
  )
}

# Grouped choices for the version dropdowns.
ref_choices <- function(commits, refs, merge, file, has_editor = FALSE, extra = NULL,
                        checkpoint = FALSE) {
  now <- c("Working tree" = "WORKTREE", "Staged (index)" = "INDEX", "HEAD (last commit)" = "HEAD")
  if (checkpoint) now <- c(now, "Checkpoint (before the latest edits)" = "CHECKPOINT")
  if (has_editor) now <- c("Editor (unsaved changes)" = "EDITOR", now)
  if (isTRUE(merge$active) && file %in% merge$conflicted) {
    now <- c(now, "Merge base (stage 1)" = ":1", "Ours (stage 2)" = ":2", "Theirs (stage 3)" = ":3")
  }
  if (length(extra)) now <- c(now, extra)
  out <- list(Now = as.list(now))
  if (nrow(commits)) out[["This file's history"]] <- as.list(named(commits$sha, commit_label(commits)))
  if (nrow(refs)) {
    out[["Branches and tags"]] <- as.list(named(refs$name, paste(refs$name, refs$short, refs$subject, sep = " \u00b7 ")))
  }
  out
}

same_text <- function(a, b) {
  norm <- function(x) sub("\n+$", "", gsub("\r\n?", "\n", x %||% ""))
  !is.null(a) && !is.null(b) && identical(norm(a), norm(b))
}

default_refs <- function(three, commits, repo, file, merge, refs, head_branch, editor) {
  if (!three) {
    if (!nrow(commits)) return(list(base = "INDEX", compare = if (editor) "EDITOR" else "WORKTREE"))
    if (editor) return(list(base = commits$sha[1], compare = "EDITOR"))
    latest <- git_read(commits$sha[1], commits$path[1], repo)
    if (nrow(commits) >= 2 && same_text(latest, git_read("WORKTREE", file, repo))) {
      return(list(base = commits$sha[2], compare = commits$sha[1]))
    }
    return(list(base = commits$sha[1], compare = "WORKTREE"))
  }
  if (isTRUE(merge$active) && file %in% merge$conflicted) {
    return(list(compare = ":2", base = ":1", theirs = ":3", extra = NULL))
  }
  up <- git_upstream(repo)
  others <- refs$name[refs$name != head_branch & !grepl(paste0("/", head_branch, "$"), refs$name)]
  theirs <- if (!is.na(up)) up else if (length(others)) others[1] else "HEAD"
  mb <- git_merge_base("HEAD", theirs, repo)
  base <- if (is.na(mb)) (if (nrow(commits)) commits$sha[1] else "HEAD") else mb
  extra <- NULL
  if (!is.na(mb) && !(mb %in% commits$sha)) {
    extra <- named(mb, paste0("Merge base of HEAD and ", theirs, " \u00b7 ", substr(mb, 1, 7)))
  }
  list(compare = "WORKTREE", base = base, theirs = theirs, extra = extra)
}

gadget_server <- function(repo, theme, start) {
  function(input, output, session) {
    meaning_serve()
    refs <- git_refs(repo)
    head_branch <- git_head_branch(repo)
    merge <- git_merge_state(repo)
    has_checkpoint <- !is.na(git_rev(CHECKPOINT_REF, repo))
    cache <- new_cache()
    first <- TRUE

    commits <- shiny::reactive({
      shiny::req(input$file)
      git_commits(input$file, repo)
    })
    editor_text <- shiny::reactive({
      shiny::req(input$file)
      editor_contents(file.path(repo, input$file))
    })

    shiny::observeEvent(list(input$file, input$three), {
      three <- isTRUE(input$three)
      cm <- commits()
      d <- default_refs(three, cm, repo, input$file, merge, refs, head_branch,
                        editor = !is.null(editor_text()))
      if (first) {                                   # honour explicit arguments once
        d$base <- start$base %||% d$base
        d$compare <- start$compare %||% d$compare
        if (three) d$theirs <- start$theirs %||% d$theirs
        first <<- FALSE
      }
      ch <- ref_choices(cm, refs, merge, input$file, has_editor = !is.null(editor_text()),
                        extra = d$extra, checkpoint = has_checkpoint)
      shiny::updateSelectizeInput(session, "base", label = if (three) "Base (middle)" else "Base (left)",
                                  choices = ch, selected = d$base)
      shiny::updateSelectizeInput(session, "compare", label = if (three) "Mine (left)" else "Compare (right)",
                                  choices = ch, selected = d$compare)
      shiny::updateSelectizeInput(session, "theirs", choices = ch, selected = d$theirs %||% "HEAD")
      session$sendCustomMessage("wdg-mode", list(three = three))
    })

    picks <- shiny::debounce(shiny::reactive(list(
      file = input$file, base = input$base, compare = input$compare,
      theirs = input$theirs, three = isTRUE(input$three)
    )), 150)

    payload <- shiny::reactive({
      s <- picks()
      shiny::req(s$file, s$base, s$compare)
      cm <- commits()
      ed <- editor_text()
      pane <- function(ref) pane_for_ref(ref, s$file, repo, cm, ed, cache)
      if (s$three) {
        shiny::req(s$theirs)
        make_payload("three", list(pane(s$compare), pane(s$base), pane(s$theirs)), s$file, theme = theme,
                     model = meaning_payload())
      } else {
        make_payload("two", list(pane(s$base), pane(s$compare)), s$file, theme = theme,
                     history = history_payload(cm, s$base, s$compare), model = meaning_payload())
      }
    })

    output$diff <- renderWorddiff(worddiff_widget(payload()))

    swap <- function() {
      b <- input$base
      shiny::updateSelectizeInput(session, "base", selected = input$compare)
      shiny::updateSelectizeInput(session, "compare", selected = b)
    }
    close <- function() {
      save_prefs(repo, list(file = input$file, three = isTRUE(input$three)))
      shiny::stopApp(invisible(NULL))
    }

    shiny::observeEvent(input$swap, swap())
    shiny::observeEvent(input$diff_swap, if (!isTRUE(input$three)) swap())
    shiny::observeEvent(input$diff_pick, {
      p <- input$diff_pick
      id <- if (identical(p$side, "base")) "base" else "compare"
      if (!identical(input[[id]], p$ref)) shiny::updateSelectizeInput(session, id, selected = p$ref)
    })
    shiny::observeEvent(input$diff_jump, {
      j <- input$diff_jump
      open_in_editor(file.path(repo, j$path), as.integer(j$line))
    })
    shiny::observeEvent(input$diff_restore, restore_text(input$diff_restore$text))
    shiny::observeEvent(input$diff_meaning_download, {
      res <- tryCatch({ meaning_model_download(quiet = TRUE); NULL },
                      error = function(e) conditionMessage(e))
      session$sendCustomMessage("worddiff-meaning",
                                list(id = "diff", status = if (is.null(res)) "ready" else "failed", message = res))
    })
    shiny::observeEvent(input$save, save_from_gadget(payload(), repo, input$file))
    shiny::observeEvent(input$done, close())
    shiny::observeEvent(input$diff_close, close())
    session$onSessionEnded(function() shiny::stopApp(invisible(NULL)))
  }
}

restore_text <- function(text) {
  if (!rs_has("insertText")) {
    shiny::showNotification("Restoring needs RStudio. Use Copy instead.", type = "warning")
    return(invisible())
  }
  n <- length(strsplit(text, "\n", fixed = TRUE)[[1]])
  ok <- if (rs_has("showQuestion")) {
    rstudioapi::showQuestion("Restore text",
                             sprintf("Insert the %d removed line%s at the cursor in the editor?", n, if (n == 1) "" else "s"),
                             ok = "Insert", cancel = "Cancel")
  } else TRUE
  if (isTRUE(ok)) {
    rstudioapi::insertText(text = paste0(text, "\n"))
    shiny::showNotification(sprintf("Restored %d line%s at the cursor.", n, if (n == 1) "" else "s"))
  }
  invisible()
}

save_from_gadget <- function(payload, repo, file) {
  stem <- sub("\\.[^.]*$", "", basename(file))
  default <- file.path(repo, paste0(stem, "-diff.html"))
  path <- if (rs_has("selectFile")) {
    rstudioapi::selectFile(caption = "Save diff as HTML", label = "Save", path = default,
                           filter = "HTML files (*.html)", existing = FALSE)
  } else {
    file.path(tempdir(), basename(default))
  }
  if (is.null(path) || !nzchar(path)) return(invisible())
  if (!grepl("\\.html?$", path, ignore.case = TRUE)) path <- paste0(path, ".html")
  diff_save(worddiff_widget(payload), path)
  shiny::showNotification(paste("Saved", path))
  if (!rs_has("selectFile")) utils::browseURL(path)
  invisible(path)
}
