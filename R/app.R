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
#' The viewer never stages, commits or checks out in git. When comparing the
#' working tree on disk, each change offers *Keep* (`a`, mark reviewed) and
#' *Undo* (`x`, revert that single change on disk, with one-click restore via
#' `z`). A collapsible *Changed* bar (`Alt+Up`/`Alt+Down`) steps through all
#' modified files, *Review* exports a Markdown or JSON audit record, and *Full
#' screen* / *Pop out* expand the viewer when you want more room. For `.qmd`,
#' `.Rmd`, `.md` and `.tex` manuscripts, the viewer also adds prose-only word
#' counts, a clickable section *Outline* (`o`), and filterable *Risks* flags
#' (`r`/`R`, including rendered equation and inline figure previews); changed
#' image files open in a visual *Side by side* / *Swipe* diff, and `.docx`
#' files are converted on the fly when `pandoc` is installed.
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
  has_checkpoint <- !is.na(git_rev(CHECKPOINT_REF, repo))
  changed <- gadget_changed_files(repo, has_checkpoint)
  files <- git_files(repo)
  all_files <- sort(unique(c(files, changed$files$path)))
  rel <- rel_path(file, repo)
  if (is.null(rel) && identical(base, "CHECKPOINT") && nrow(changed$files)) rel <- changed$files$path[1]
  rel <- rel %||% prefs$file
  shown <- sort(unique(c(files[is_supported(files)], changed$files$path)))
  if (is.null(rel) || !(rel %in% all_files)) rel <- if (!is.null(prefs$file) && prefs$file %in% all_files) prefs$file else shown[1]
  if (is.null(rel) || is.na(rel)) stop("No files to compare in ", repo, ".", call. = FALSE)
  if (!(rel %in% shown)) shown <- sort(c(shown, rel))

  theme <- ide_theme()
  open_changed <- identical(base, "CHECKPOINT") && nrow(changed$files) > 0
  ui <- gadget_ui(file_choices(shown, changed$files, changed$source), rel,
                  dark = identical(theme, "dark"), three_way = three_way,
                  changed = changed, open_changed = open_changed)
  server <- gadget_server(repo, theme,
                          start = list(file = rel, base = base, compare = compare, theirs = theirs),
                          changed = changed, open_changed = open_changed)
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
#' Positron has no Addins menu; install the companion extension
#' (`worddiff-positron`, available from GitHub Releases) for an editor-toolbar
#' button, `Ctrl+Alt+D` / `Cmd+Alt+D` shortcut, Command Palette commands and a
#' live checkpoint status bar, or call [word_diff()] / [checkpoint()] from the
#' console.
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
    onDropdownOpen = I("function($dd) { if (window.wdgPositionDropdown) window.wdgPositionDropdown(this, $dd); }"),
    render = I(paste0(
      "{option: function(item, escape) {",
      "  var raw = String(item.label);",
      "  var tip = escape(raw.replace(/ \\u00b7 AI:([^\\u00b7]*)$/, function(_, a) { return a && a !== 'AI' ? ' \\u00b7 AI (' + a + ')' : ' \\u00b7 AI'; }));",
      "  var p = raw.split(' \\u00b7 ');",
      "  if (p.length < 3) return '<div class=\"wdg-opt\" title=\"' + tip + '\"><span class=\"wdg-subj\">' + escape(raw) + '</span></div>';",
      "  var ai = '';",
      "  if (p.length >= 4 && /^AI:/.test(p[p.length - 1])) { ai = p.pop().slice(3); }",
      "  var badge = ai ? '<span class=\"wdg-ai\">' + escape(ai === 'AI' ? 'AI' : 'AI \\u00b7 ' + ai) + '</span>' : '';",
      "  return '<div class=\"wdg-opt\" title=\"' + tip + '\"><span class=\"wdg-sha\">' + escape(p[0]) + '</span><span class=\"wdg-date\">' + escape(p[1]) +",
      "    '</span>' + badge + '<span class=\"wdg-subj\">' + escape(p.slice(2).join(' \\u00b7 ')) + '</span></div>';",
      "}, item: function(item, escape) {",
      "  var raw = String(item.label);",
      "  var tip = escape(raw.replace(/ \\u00b7 AI:([^\\u00b7]*)$/, function(_, a) { return a && a !== 'AI' ? ' \\u00b7 AI (' + a + ')' : ' \\u00b7 AI'; }));",
      "  var p = raw.split(' \\u00b7 ');",
      "  if (p.length < 3) return '<div title=\"' + tip + '\">' + escape(raw) + '</div>';",
      "  var ai = '';",
      "  if (p.length >= 4 && /^AI:/.test(p[p.length - 1])) { ai = p.pop().slice(3); }",
      "  var badge = ai ? '<span class=\"wdg-ai\">' + escape(ai === 'AI' ? 'AI' : ai) + '</span>' : '';",
      "  return '<div class=\"wdg-opt\" title=\"' + tip + '\"><span class=\"wdg-sha\">' + escape(p[0]) + '</span>' + badge + '<span class=\"wdg-subj\">' + escape(p[2]) + '</span></div>';",
      "}}"))
  )
}

file_select_options <- function() {
  list(
    searchField = list("label", "value"),
    maxOptions = 2000,
    onDropdownOpen = I("function($dd) { if (window.wdgPositionDropdown) window.wdgPositionDropdown(this, $dd); }"),
    render = I(paste0(
      "{option: function(item, escape) {",
      "  var raw = String(item.label);",
      "  var m = raw.match(/^([AMDRC]) \\u00b7 (.*)$/);",
      "  if (!m) return '<div class=\"wdg-opt\" title=\"' + escape(raw) + '\"><span class=\"wdg-subj\">' + escape(raw) + '</span></div>';",
      "  return '<div class=\"wdg-opt\" title=\"' + escape(m[2]) + '\"><span class=\"wdg-st wdg-st-' + m[1] + '\">' + m[1] + '</span><span class=\"wdg-subj\">' + escape(m[2]) + '</span></div>';",
      "}, item: function(item, escape) {",
      "  var raw = String(item.label);",
      "  var m = raw.match(/^([AMDRC]) \\u00b7 (.*)$/);",
      "  if (!m) return '<div title=\"' + escape(raw) + '\">' + escape(raw) + '</div>';",
      "  return '<div class=\"wdg-opt\" title=\"' + escape(m[2]) + '\"><span class=\"wdg-st wdg-st-' + m[1] + '\">' + m[1] + '</span><span class=\"wdg-subj\">' + escape(m[2]) + '</span></div>';",
      "}}"))
  )
}

gadget_changed_files <- function(repo, has_checkpoint = !is.na(git_rev(CHECKPOINT_REF, repo))) {
  df <- if (has_checkpoint) checkpoint_files(repo) else git_changed_files(repo)
  if (nrow(df)) df <- df[order(df$path), , drop = FALSE]
  rownames(df) <- NULL
  list(source = if (has_checkpoint) "checkpoint" else "head", files = df)
}

file_choices <- function(files, changed_df, source = "head") {
  if (is.null(changed_df) || !nrow(changed_df)) return(files)
  ch_paths <- changed_df$path
  ch_labels <- paste(changed_df$status, ch_paths, sep = " \u00b7 ")
  grp <- if (identical(source, "checkpoint")) {
    sprintf("Changed since checkpoint (%d)", nrow(changed_df))
  } else {
    sprintf("Changed since HEAD (%d)", nrow(changed_df))
  }
  out <- list()
  out[[grp]] <- as.list(named(ch_paths, ch_labels))
  rest <- setdiff(files, ch_paths)
  if (length(rest)) out[["Other files"]] <- as.list(named(rest, rest))
  out
}

gadget_css <- function(dark = FALSE) {
  vars <- if (dark) {
    ":root { --wdg-ai: #c084fc; --wdg-ai-bg: rgba(192,132,252,.18); --wdg-st-a: #7ee787; --wdg-st-m: #e3b341; --wdg-st-d: #ff9b93; --wdg-st-r: #c084fc; --wdg-dd-shadow: 0 8px 24px rgba(0,0,0,.45); }"
  } else {
    ":root { --wdg-ai: #7c3aed; --wdg-ai-bg: rgba(124,58,237,.12); --wdg-st-a: #1a7f37; --wdg-st-m: #9a6700; --wdg-st-d: #b3261e; --wdg-st-r: #7c3aed; --wdg-dd-shadow: 0 8px 24px rgba(0,0,0,.16); }"
  }
  paste0(vars, "
  html, body { height: 100%; }
  html:fullscreen, html:-webkit-full-screen { background-color: var(--bs-body-bg); }
  .wdg-bar { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap;
    padding: 8px 12px 10px; border-bottom: 1px solid var(--bs-border-color); }
  .wdg-field { flex: 1 1 210px; min-width: 170px; }
  .wdg-file { flex: 1.15 1 220px; }
  .wdg-base, .wdg-compare { flex: 1.35 1 260px; }
  .wdg-field .shiny-input-container, .wdg-field .form-group { width: 100% !important; margin-bottom: 0; }
  .wdg-field label { font-size: 11.5px; color: var(--bs-secondary-color); margin-bottom: 3px; font-weight: 400; }
  .wdg-bar .selectize-input { min-height: 32px; padding: 5px 26px 5px 10px; font-size: 13px; border-radius: 7px;
    box-shadow: none; white-space: nowrap; overflow: hidden; }
  .wdg-bar .selectize-input > input { max-width: 100%; }
  .wdg-bar .selectize-dropdown .option.active .wdg-ai {
    color: #ffffff; border-color: rgba(255, 255, 255, .7); background: rgba(255, 255, 255, .18); }
  .wdg-bar .selectize-dropdown { font-size: 13px; z-index: 1040; box-shadow: var(--wdg-dd-shadow); }
  .wdg-base .selectize-dropdown, .wdg-compare .selectize-dropdown, .wdg-theirs .selectize-dropdown {
    min-width: min(560px, 88vw); width: max-content !important; max-width: min(780px, 94vw); }
  .wdg-file .selectize-dropdown {
    min-width: min(340px, 88vw); width: max-content !important; max-width: min(640px, 94vw); }
  .wdg-bar .selectize-dropdown.wdg-dd-right { left: auto !important; right: 0 !important; }
  .wdg-bar .selectize-dropdown-content { max-height: min(420px, 60vh); }
  .wdg-bar .selectize-dropdown .option { padding: 6px 10px; }
  .wdg-opt { display: flex; gap: 6px; align-items: baseline; white-space: nowrap; overflow: hidden; }
  .wdg-sha { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-weight: 600; font-size: 12px;
    flex: none; white-space: nowrap; }
  .wdg-date { color: var(--bs-secondary-color); font-size: 12px; min-width: 3.8em; flex: none; white-space: nowrap; }
  .wdg-subj { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .wdg-bar .selectize-dropdown .wdg-opt { white-space: normal; line-height: 1.35; align-items: baseline; }
  .wdg-bar .selectize-dropdown .wdg-subj { flex: 1 1 auto; white-space: normal; display: -webkit-box;
    -webkit-box-orient: vertical; -webkit-line-clamp: 2; word-break: break-word; }
  .wdg-ai { display: inline-block; font-size: 10.5px; font-weight: 600; line-height: 1.25;
    padding: 1px 5px; border-radius: 999px; flex: none; white-space: nowrap;
    color: var(--wdg-ai); background: var(--wdg-ai-bg); border: 1px solid var(--wdg-ai); }
  .wdg-st { display: inline-block; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
    font-size: 11px; font-weight: 700; width: 1.35em; text-align: center; border-radius: 4px; flex: none; }
  .wdg-st-A { color: var(--wdg-st-a); background: rgba(46, 160, 67, .16); }
  .wdg-st-M { color: var(--wdg-st-m); background: rgba(212, 167, 44, .22); }
  .wdg-st-D { color: var(--wdg-st-d); background: rgba(255, 92, 92, .18); }
  .wdg-st-R, .wdg-st-C { color: var(--wdg-st-r); background: var(--wdg-ai-bg); }
  .wdg-bar .btn { height: 32px; padding: 0 12px; font-size: 13px; border-radius: 7px; white-space: nowrap; }
  .wdg-swap { align-self: flex-end; }
  .wdg-theirs { display: none; }
  .wdg-bar.is-three .wdg-theirs { display: block; }
  .wdg-bar.is-three .wdg-swap { display: none; }
  .wdg-bar.is-three .wdg-compare { order: 1; }
  .wdg-bar.is-three .wdg-base { order: 2; }
  .wdg-bar.is-three .wdg-theirs { order: 3; }
  .wdg-actions { order: 9; margin-left: auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .wdg-actions .shiny-input-container { margin-bottom: 0; width: auto !important; }
  .wdg-actions .form-check { margin: 0 6px 0 0; font-size: 13px; }
  .wdg-changed { padding: 7px 12px; border-bottom: 1px solid var(--bs-border-color);
    background: var(--bs-tertiary-bg, rgba(128,128,128,.06)); }
  .wdg-changed[hidden] { display: none !important; }
  .wdg-changed-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;
    font-size: 12px; color: var(--bs-secondary-color); }
  .wdg-changed-title { font-weight: 600; color: var(--bs-body-color); }
  .wdg-changed-tools { margin-left: auto; display: flex; gap: 6px; align-items: center; }
  .wdg-changed-tools .btn { height: 24px; padding: 0 8px; font-size: 12px; border-radius: 6px; white-space: nowrap; }
  .wdg-changed-list { display: flex; flex-wrap: wrap; gap: 5px; max-height: 108px; overflow-y: auto; }
  .wdg-cfile { display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
    padding: 2px 8px 2px 5px; font-size: 12px; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--bs-border-color); background: var(--bs-body-bg); color: var(--bs-body-color); }
  .wdg-cfile:hover { border-color: var(--bs-primary); }
  .wdg-cfile.is-active { border-color: var(--bs-primary); background: rgba(59, 111, 217, .12); font-weight: 600; }
  .wdg-cfile.is-reviewed { border-color: var(--wdg-st-a); }
  .wdg-crev { font-size: 11px; font-weight: 600; color: var(--wdg-st-a); flex: none; }
  .wdg-cprog { font-size: 11px; color: var(--bs-secondary-color); flex: none; font-variant-numeric: tabular-nums; }
  .wdg-cpath { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wdg-rev-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-bottom: 12px; }
  .wdg-rev-stat { padding: 8px 10px; border: 1px solid var(--bs-border-color); border-radius: 8px; }
  .wdg-rev-num { font-size: 18px; font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .wdg-rev-lbl { font-size: 11.5px; color: var(--bs-secondary-color); }
  .wdg-rev-tbl { width: 100%; font-size: 12.5px; border-collapse: collapse; margin-bottom: 12px; }
  .wdg-rev-tbl th, .wdg-rev-tbl td { padding: 5px 8px; border-bottom: 1px solid var(--bs-border-color); text-align: left; }
  .wdg-rev-tbl th { font-size: 11.5px; color: var(--bs-secondary-color); font-weight: 600; }
  .wdg-main { min-height: 0; }
  ")
}

gadget_js <- function() {
  "
  function wdgFsEl() {
    return document.fullscreenElement || document.webkitFullscreenElement ||
      document.mozFullScreenElement || document.msFullscreenElement || null;
  }
  function wdgSyncFs() {
    var btn = document.querySelector('[data-wdg-fs]');
    if (!btn) return;
    var on = !!wdgFsEl();
    btn.textContent = on ? 'Exit full screen' : 'Full screen';
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? 'Exit full screen (Esc)' : 'Toggle full screen';
  }
  function wdgFsFallback() {
    var msg = 'Full screen is blocked in this viewer. Use Pop out to open in a resizable browser window.';
    if (window.Shiny && Shiny.notifications && Shiny.notifications.show) {
      Shiny.notifications.show({ html: msg, type: 'warning', duration: 4500 });
    } else {
      var btn = document.querySelector('[data-wdg-fs]');
      if (btn) btn.title = msg;
    }
  }
  function wdgExitFs() {
    var exit = document.exitFullscreen || document.webkitExitFullscreen ||
      document.mozCancelFullScreen || document.msExitFullscreen;
    if (!exit) return;
    try {
      var res = exit.call(document);
      if (res && typeof res.catch === 'function') res.catch(function() {});
    } catch (e) {}
  }
  function wdgAdjustDd(dd) {
    if (!dd || !dd.offsetWidth) return;
    var ctrl = dd.parentElement;
    if (!ctrl) return;
    dd.classList.remove('wdg-dd-right');
    dd.style.removeProperty('right');
    dd.style.left = '0px';
    var vw = document.documentElement.clientWidth || window.innerWidth;
    var pad = 12;
    var ctrlRect = ctrl.getBoundingClientRect();
    var ddWidth = dd.offsetWidth;
    if (ctrlRect.left + ddWidth <= vw - pad) return;
    if (ctrlRect.right - ddWidth >= pad) {
      dd.classList.add('wdg-dd-right');
      return;
    }
    var targetLeft = Math.max(pad, vw - pad - ddWidth);
    dd.style.left = Math.round(targetLeft - ctrlRect.left) + 'px';
  }
  window.wdgPositionDropdown = function(inst, $dd) {
    var dd = $dd && ($dd[0] || $dd);
    if (inst && !inst._wdgPosHooked && typeof inst.positionDropdown === 'function') {
      var origPos = inst.positionDropdown;
      inst._wdgPosHooked = true;
      inst.positionDropdown = function() {
        origPos.apply(this, arguments);
        wdgAdjustDd(this.$dropdown && this.$dropdown[0]);
      };
    }
    wdgAdjustDd(dd);
  };
  $(document).on('shiny:connected', function() {
    Shiny.addCustomMessageHandler('wdg-mode', function(m) {
      document.querySelector('.wdg-bar').classList.toggle('is-three', !!m.three);
    });
    Shiny.addCustomMessageHandler('wdg-changed-open', function(m) {
      var el = document.getElementById('wdg-changed-drawer');
      if (el) el.hidden = !m.open;
      var btn = document.getElementById('toggle_changed');
      if (btn) btn.classList.toggle('active', !!m.open);
    });
    Shiny.addCustomMessageHandler('wdg-undo-stack', function(m) {
      var wrap = document.getElementById('wdg-undo-wrap');
      if (wrap) wrap.hidden = !(m && m.n > 0);
      var btn = document.getElementById('undo_revert');
      if (btn && m) btn.textContent = m.n > 1 ? 'Undo revert (' + m.n + ')' : 'Undo revert';
    });
    Shiny.addCustomMessageHandler('wdg-popout', function(m) {
      var u = (m && m.url) || window.location.href;
      var w = window.open(u, '_blank');
      if (!w && window.Shiny && Shiny.notifications && Shiny.notifications.show) {
        Shiny.notifications.show({
          html: 'Could not open a browser window automatically. Open ' + u + ' in your browser.',
          type: 'warning',
          duration: 6000
        });
      }
    });
  });
  $(document).on('click', '.wdg-cfile', function() {
    var p = this.getAttribute('data-path');
    if (p && window.Shiny) {
      Shiny.setInputValue('wdg_pick_file', { path: p, nonce: Date.now() }, { priority: 'event' });
    }
  });
  $(document).on('click', '[data-wdg-fs]', function() {
    if (wdgFsEl()) {
      wdgExitFs();
      return;
    }
    var root = document.documentElement;
    var req = root && (root.requestFullscreen || root.webkitRequestFullscreen ||
      root.mozRequestFullScreen || root.msRequestFullscreen);
    if (!req || document.fullscreenEnabled === false) {
      wdgFsFallback();
      return;
    }
    try {
      var res = req.call(root);
      if (res && typeof res.catch === 'function') {
        res.catch(function() { wdgFsFallback(); });
      }
    } catch (e) {
      wdgFsFallback();
    }
  });
  document.addEventListener('fullscreenchange', wdgSyncFs);
  document.addEventListener('webkitfullscreenchange', wdgSyncFs);
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && wdgFsEl()) {
      e.preventDefault();
      e.stopPropagation();
      wdgExitFs();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      var tg = e.target, tag = tg && tg.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
      if (document.querySelector('.modal.show') || document.querySelector('.wd-help:not([hidden])')) return;
      e.preventDefault();
      e.stopPropagation();
      if (window.Shiny) {
        Shiny.setInputValue('wdg_step_file', {
          dir: e.key === 'ArrowDown' ? 1 : -1,
          nonce: Date.now()
        }, { priority: 'event' });
      }
    }
  }, true);
  window.addEventListener('resize', function() {
    var open = document.querySelectorAll('.wdg-bar .selectize-dropdown');
    for (var i = 0; i < open.length; i++) {
      if (open[i].style.display !== 'none' && open[i].offsetWidth) wdgAdjustDd(open[i]);
    }
  });
  "
}

gadget_ui <- function(files, selected, dark = FALSE, three_way = FALSE,
                      changed = NULL, open_changed = FALSE) {
  theme <- bslib::bs_theme(
    version = 5,
    bg = if (dark) "#0f1216" else "#ffffff",
    fg = if (dark) "#e6edf3" else "#1f2328",
    primary = if (dark) "#6d9cff" else "#3b6fd9",
    base_font = bslib::font_collection("system-ui", "-apple-system", "Segoe UI", "Roboto",
                                       "Helvetica Neue", "Arial", "sans-serif"),
    "font-size-base" = "0.875rem"
  )
  sel <- function(id, label, cls, choices = NULL, selected = NULL, opts = select_options()) {
    htmltools::div(class = paste("wdg-field", cls),
                   shiny::selectizeInput(id, label, choices = choices, selected = selected,
                                         width = "100%", options = opts))
  }
  n_changed <- if (!is.null(changed) && !is.null(changed$files)) nrow(changed$files) else 0L
  changed_btn <- if (n_changed > 0L) {
    shiny::actionButton(
      "toggle_changed",
      sprintf("Changed (%d)", n_changed),
      class = paste("btn-outline-secondary", if (open_changed) "active"),
      title = if (identical(changed$source, "checkpoint")) {
        "Show files changed since the checkpoint"
      } else {
        "Show files changed since HEAD"
      }
    )
  }
  drawer <- if (n_changed > 0L) {
    htmltools::tags$div(
      id = "wdg-changed-drawer",
      class = "wdg-changed",
      hidden = if (!open_changed) NA else NULL,
      shiny::uiOutput("changed_panel")
    )
  }
  bslib::page_fillable(
    title = "worddiff", theme = theme, padding = 0, gap = 0,
    htmltools::tags$head(htmltools::tags$style(htmltools::HTML(gadget_css(dark = dark))),
                         htmltools::tags$script(htmltools::HTML(gadget_js()))),
    htmltools::div(
      class = paste("wdg-bar", if (three_way) "is-three"),
      sel("file", "File", "wdg-file", choices = files, selected = selected, opts = file_select_options()),
      sel("base", if (three_way) "Base (middle)" else "Base (left)", "wdg-base"),
      shiny::actionButton("swap", "Swap", class = "btn-outline-secondary wdg-swap",
                          title = "Swap Base and Compare (s)"),
      sel("compare", if (three_way) "Mine (left)" else "Compare (right)", "wdg-compare"),
      sel("theirs", "Theirs (right)", "wdg-theirs"),
      htmltools::div(
        class = "wdg-actions",
        htmltools::tags$span(
          id = "wdg-undo-wrap",
          hidden = NA,
          shiny::actionButton("undo_revert", "Undo revert", class = "btn-outline-secondary",
                              title = "Restore the last undone change on disk (z)")
        ),
        changed_btn,
        bslib::input_switch("three", "Three-way", value = three_way),
        shiny::actionButton("review", "Review", class = "btn-outline-secondary",
                            title = "View review progress and export a Markdown or JSON record"),
        shiny::actionButton("save", "Save HTML", class = "btn-outline-secondary",
                            title = "Save this diff as one HTML file to share"),
        htmltools::tags$button(
          id = "fullscreen",
          type = "button",
          class = "btn btn-outline-secondary",
          `data-wdg-fs` = "",
          `aria-pressed` = "false",
          title = "Toggle full screen",
          "Full screen"
        ),
        shiny::actionButton("popout", "Pop out", class = "btn-outline-secondary",
                            title = "Open in a resizable web browser window"),
        shiny::actionButton("done", "Done", class = "btn-primary")
      )
    ),
    drawer,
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
  if (is.null(a) || is.null(b)) return(FALSE)
  if ((length(a) == 1L && is.na(a)) || (length(b) == 1L && is.na(b))) return(FALSE)
  norm <- function(x) sub("\n+$", "", gsub("\r\n?", "\n", x %||% ""))
  identical(norm(a), norm(b))
}

default_refs <- function(three, commits, repo, file, merge, refs, head_branch, editor) {
  if (!three) {
    if (!nrow(commits)) return(list(base = "INDEX", compare = if (editor) "EDITOR" else "WORKTREE"))
    if (editor) return(list(base = commits$sha[1], compare = "EDITOR"))
    if (is_image(file) || is_docx(file)) {
      latest_raw <- git_read_raw(commits$sha[1], commits$path[1], repo)
      wt_raw <- git_read_raw("WORKTREE", file, repo)
      if (nrow(commits) >= 2 && !is.null(latest_raw) && !is.null(wt_raw) && identical(latest_raw, wt_raw)) {
        return(list(base = commits$sha[2], compare = commits$sha[1]))
      }
      return(list(base = commits$sha[1], compare = "WORKTREE"))
    }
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

session_url <- function(cd) {
  if (is.null(cd)) return(NULL)
  proto <- cd$url_protocol %||% ""
  host <- cd$url_hostname %||% ""
  if (!nzchar(proto) || !nzchar(host)) return(NULL)
  port <- cd$url_port %||% ""
  path <- cd$url_pathname %||% "/"
  if (!nzchar(path)) path <- "/"
  search <- cd$url_search %||% ""
  port_part <- if (nzchar(port)) paste0(":", port) else ""
  paste0(proto, "//", host, port_part, path, search)
}

gadget_server <- function(repo, theme, start, changed = NULL, open_changed = FALSE) {
  active_sessions <- new.env(parent = emptyenv())
  active_sessions$n <- 0L
  active_sessions$handoff <- NULL

  function(input, output, session) {
    active_sessions$n <- active_sessions$n + 1L
    meaning_serve()
    refs <- git_refs(repo)
    head_branch <- git_head_branch(repo)
    merge <- git_merge_state(repo)
    has_checkpoint <- !is.na(git_rev(CHECKPOINT_REF, repo))
    changed_val <- shiny::reactiveVal(changed %||% gadget_changed_files(repo, has_checkpoint))
    drawer_open <- shiny::reactiveVal(isTRUE(open_changed))
    disk_rev <- shiny::reactiveVal(0L)
    undo_stack <- shiny::reactiveVal(list())
    review_states <- shiny::reactiveVal(list())
    review_actions <- shiny::reactiveVal(list())
    cache <- new_cache()
    first <- TRUE
    prefer_checkpoint <- FALSE

    handoff <- active_sessions$handoff
    active_sessions$handoff <- NULL
    start_cur <- if (!is.null(handoff)) handoff else start
    handoff_file <- if (!is.null(handoff) && !is.null(handoff$file) && nzchar(handoff$file)) handoff$file else NULL
    handoff_three <- if (!is.null(handoff) && !is.null(handoff$three)) isTRUE(handoff$three) else NULL
    handoff_skips <- 0L
    if (!is.null(handoff)) {
      if (!is.null(handoff_file)) {
        shiny::updateSelectizeInput(session, "file", selected = handoff_file)
      }
      if (!is.null(handoff_three)) {
        bslib::update_switch("three", value = handoff_three, session = session)
      }
      if (isTRUE(handoff$open_changed)) {
        drawer_open(TRUE)
        session$sendCustomMessage("wdg-changed-open", list(open = TRUE))
      }
    }

    refresh_changed <- function() {
      has_checkpoint <<- !is.na(git_rev(CHECKPOINT_REF, repo))
      ch <- gadget_changed_files(repo, has_checkpoint)
      changed_val(ch)
      files <- git_files(repo)
      shown <- sort(unique(c(files[is_supported(files)], ch$files$path, input$file)))
      shiny::updateSelectizeInput(session, "file",
                                  choices = file_choices(shown, ch$files, ch$source),
                                  selected = input$file)
      shiny::updateActionButton(session, "toggle_changed",
                                label = sprintf("Changed (%d)", nrow(ch$files)))
    }

    commits <- shiny::reactive({
      shiny::req(input$file)
      git_commits(input$file, repo)
    })
    editor_text <- shiny::reactive({
      shiny::req(input$file)
      editor_contents(file.path(repo, input$file))
    })

    shiny::observeEvent(list(input$file, input$three), {
      if (first && (!is.null(handoff_file) || !is.null(handoff_three))) {
        wait_file <- !is.null(handoff_file) && !identical(input$file, handoff_file)
        wait_three <- !is.null(handoff_three) && !identical(isTRUE(input$three), handoff_three)
        if ((wait_file || wait_three) && handoff_skips < 2L) {
          handoff_skips <<- handoff_skips + 1L
          if (!wait_file) handoff_file <<- NULL
          if (!wait_three) handoff_three <<- NULL
          return()
        }
        handoff_file <<- NULL
        handoff_three <<- NULL
      }
      three <- isTRUE(input$three)
      cm <- commits()
      has_ed <- !is.null(editor_text())
      d <- default_refs(three, cm, repo, input$file, merge, refs, head_branch,
                        editor = has_ed)
      if (first) {                                   # honour explicit arguments once
        d$base <- start_cur$base %||% d$base
        d$compare <- start_cur$compare %||% d$compare
        if (three) d$theirs <- start_cur$theirs %||% d$theirs
        first <<- FALSE
      } else if (!three && has_checkpoint &&
                 (prefer_checkpoint || identical(shiny::isolate(input$base), "CHECKPOINT"))) {
        d$base <- "CHECKPOINT"
        d$compare <- if (has_ed) "EDITOR" else "WORKTREE"
        prefer_checkpoint <<- FALSE
      } else {
        prefer_checkpoint <<- FALSE
      }
      ch <- ref_choices(cm, refs, merge, input$file, has_editor = has_ed,
                        extra = d$extra, checkpoint = has_checkpoint)
      shiny::updateSelectizeInput(session, "base", label = if (three) "Base (middle)" else "Base (left)",
                                  choices = ch, selected = d$base)
      shiny::updateSelectizeInput(session, "compare", label = if (three) "Mine (left)" else "Compare (right)",
                                  choices = ch, selected = d$compare)
      shiny::updateSelectizeInput(session, "theirs", choices = ch, selected = d$theirs %||% "HEAD")
      session$sendCustomMessage("wdg-mode", list(three = three))
    })

    output$changed_panel <- shiny::renderUI({
      ch <- changed_val()
      df <- ch$files
      n <- nrow(df)
      rst <- review_states()
      src_label <- if (identical(ch$source, "checkpoint")) "since checkpoint" else "since HEAD"
      n_rev <- if (n > 0L) sum(vapply(df$path, function(p) file_is_reviewed(rst[[p]]), logical(1))) else 0L
      title <- if (n == 0L) {
        paste("No files changed", src_label)
      } else {
        base_t <- sprintf("%d %s changed %s", n, if (n == 1L) "file" else "files", src_label)
        if (n_rev > 0L) sprintf("%s \u00b7 %d of %d reviewed", base_t, n_rev, n) else base_t
      }
      cur <- input$file %||% ""
      cur_base <- input$base %||% ""
      vs_cp_btn <- if (identical(ch$source, "checkpoint") && !isTRUE(input$three) &&
                       !identical(cur_base, "CHECKPOINT") && n > 0L) {
        shiny::actionButton("vs_checkpoint", "Compare vs Checkpoint", class = "btn-outline-primary")
      }
      nav_btns <- if (n > 1L) {
        htmltools::tagList(
          shiny::actionButton("changed_prev", "\u2190 Prev", class = "btn-outline-secondary",
                              title = "Previous changed file (Alt+Up)"),
          shiny::actionButton("changed_next", "Next \u2192", class = "btn-outline-secondary",
                              title = "Next changed file (Alt+Down)")
        )
      }
      items <- if (n > 0L) {
        lapply(seq_len(n), function(i) {
          p <- df$path[i]; s <- df$status[i]
          status_word <- switch(s, A = "Added", M = "Modified", D = "Deleted", R = "Renamed", C = "Copied", s)
          st <- rst[[p]]
          is_rev <- file_is_reviewed(st)
          badge <- if (is_rev) {
            htmltools::tags$span(class = "wdg-crev", "\u2713")
          } else if (!is.null(st) && (st$keptCount %||% 0L) > 0L) {
            htmltools::tags$span(class = "wdg-cprog", paste0(st$keptCount, "/", st$substantiveBlocks %||% st$totalBlocks))
          }
          htmltools::tags$button(
            type = "button",
            class = paste("wdg-cfile", if (identical(p, cur)) "is-active", if (is_rev) "is-reviewed"),
            `data-path` = p,
            title = paste0(status_word, ": ", p, if (is_rev) " (reviewed)" else ""),
            htmltools::tags$span(class = paste0("wdg-st wdg-st-", s), s),
            htmltools::tags$span(class = "wdg-cpath", p),
            badge
          )
        })
      }
      htmltools::tagList(
        htmltools::div(
          class = "wdg-changed-head",
          htmltools::span(class = "wdg-changed-title", title),
          htmltools::div(
            class = "wdg-changed-tools",
            vs_cp_btn,
            nav_btns,
            shiny::actionButton("changed_refresh", "Refresh", class = "btn-outline-secondary",
                                title = "Rescan changed files")
          )
        ),
        if (n > 0L) htmltools::div(class = "wdg-changed-list", items)
      )
    })

    pick_changed_file <- function(path) {
      ch <- changed_val()
      if (identical(ch$source, "checkpoint") && !isTRUE(input$three)) {
        if (identical(input$file, path)) {
          shiny::updateSelectizeInput(session, "base", selected = "CHECKPOINT")
          shiny::updateSelectizeInput(session, "compare",
                                      selected = if (!is.null(editor_text())) "EDITOR" else "WORKTREE")
          return(invisible())
        }
        prefer_checkpoint <<- TRUE
      }
      shiny::updateSelectizeInput(session, "file", selected = path)
    }

    step_changed_file <- function(dir) {
      df <- changed_val()$files
      n <- nrow(df)
      if (!n) return(invisible())
      i <- match(input$file, df$path)
      nxt <- if (is.na(i)) 1L else ((i - 1L + dir) %% n) + 1L
      pick_changed_file(df$path[nxt])
    }

    shiny::observeEvent(input$toggle_changed, {
      nxt <- !isTRUE(drawer_open())
      drawer_open(nxt)
      session$sendCustomMessage("wdg-changed-open", list(open = nxt))
    })
    shiny::observeEvent(input$wdg_pick_file, {
      p <- input$wdg_pick_file$path
      if (!is.null(p) && nzchar(p)) pick_changed_file(p)
    })
    shiny::observeEvent(input$changed_prev, step_changed_file(-1L))
    shiny::observeEvent(input$changed_next, step_changed_file(1L))
    shiny::observeEvent(input$wdg_step_file, {
      d <- input$wdg_step_file$dir
      if (!is.null(d) && d %in% c(-1, 1)) {
        if (!nrow(changed_val()$files)) {
          session$sendCustomMessage("worddiff-toast", list(id = "diff", message = "No changed files"))
        } else {
          step_changed_file(as.integer(d))
        }
      }
    })
    shiny::observeEvent(input$vs_checkpoint, {
      if (has_checkpoint && !isTRUE(input$three)) {
        shiny::updateSelectizeInput(session, "base", selected = "CHECKPOINT")
        shiny::updateSelectizeInput(session, "compare",
                                    selected = if (!is.null(editor_text())) "EDITOR" else "WORKTREE")
      }
    })
    shiny::observeEvent(input$changed_refresh, refresh_changed())

    picks <- shiny::debounce(shiny::reactive(list(
      file = input$file, base = input$base, compare = input$compare,
      theirs = input$theirs, three = isTRUE(input$three)
    )), 150)

    payload <- shiny::reactive({
      disk_rev()
      s <- picks()
      shiny::req(s$file, s$base, s$compare)
      cm <- commits()
      ed <- editor_text()
      pane <- function(ref) pane_for_ref(ref, s$file, repo, cm, ed, cache)
      if (s$three) {
        shiny::req(s$theirs)
        p_cmp <- pane(s$compare); p_base <- pane(s$base); p_th <- pane(s$theirs)
        doc_txt <- p_cmp$text %||% p_base$text
        bib <- bib_keys_for_file(s$file, repo, doc_txt)
        assets <- doc_assets_for_file(s$file, repo, doc_txt,
                                      base_text = p_base$text,
                                      base_ref = s$base, compare_ref = s$compare)
        make_payload("three", list(p_cmp, p_base, p_th), s$file, theme = theme,
                     model = meaning_payload(), bib = bib, assets = assets)
      } else {
        p_base <- pane(s$base); p_cmp <- pane(s$compare)
        doc_txt <- p_cmp$text %||% p_base$text
        bib <- bib_keys_for_file(s$file, repo, doc_txt)
        assets <- doc_assets_for_file(s$file, repo, doc_txt,
                                      base_text = p_base$text,
                                      base_ref = s$base, compare_ref = s$compare)
        make_payload("two", list(p_base, p_cmp), s$file, theme = theme,
                     history = history_payload(cm, s$base, s$compare), model = meaning_payload(),
                     bib = bib, assets = assets)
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
    shiny::observeEvent(input$diff_undo_block, {
      u <- input$diff_undo_block
      res <- apply_hunk_revert(
        repo = repo, path = u$path,
        b_start = u$bStart, b_end = u$bEnd,
        expected = u$expected, replacement = u$replacement,
        absent_side = isTRUE(u$absentSide)
      )
      if (!isTRUE(res$ok)) {
        shiny::showNotification(res$message %||% "Could not undo change.", type = "warning")
        return()
      }
      st <- c(undo_stack(), list(list(path = res$path, prev_raw = res$prev_raw, prev_existed = res$prev_existed)))
      undo_stack(st)
      review_actions(c(review_actions(), list(list(
        time = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
        type = if (isTRUE(u$absentSide)) "restore_file" else "undo_block",
        path = res$path,
        line = as.integer(u$bStart %||% 0L) + 1L
      ))))
      session$sendCustomMessage("wdg-undo-stack", list(n = length(st)))
      disk_rev(disk_rev() + 1L)
      refresh_changed()
      msg <- if (isTRUE(u$absentSide)) "Restored file on disk (z to undo)" else "Undid change on disk (z to undo)"
      session$sendCustomMessage("worddiff-toast", list(id = "diff", message = msg))
    })
    do_undo_revert <- function() {
      st <- undo_stack()
      if (!length(st)) {
        session$sendCustomMessage("worddiff-toast", list(id = "diff", message = "Nothing to restore"))
        return(invisible())
      }
      top <- st[[length(st)]]
      res <- restore_file_snapshot(repo, top$path, top$prev_raw, top$prev_existed)
      if (!isTRUE(res$ok)) {
        shiny::showNotification(res$message %||% "Could not restore previous file state.", type = "warning")
        return(invisible())
      }
      st <- st[-length(st)]
      undo_stack(st)
      review_actions(c(review_actions(), list(list(
        time = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
        type = "undo_revert",
        path = top$path,
        line = NA_integer_
      ))))
      session$sendCustomMessage("wdg-undo-stack", list(n = length(st)))
      disk_rev(disk_rev() + 1L)
      refresh_changed()
      session$sendCustomMessage("worddiff-toast", list(id = "diff", message = "Restored previous file state"))
      invisible()
    }
    shiny::observeEvent(input$undo_revert, do_undo_revert())
    shiny::observeEvent(input$diff_undo_revert, do_undo_revert())
    shiny::observeEvent(input$diff_review_state, {
      st <- input$diff_review_state
      if (!is.null(st) && !is.null(st$file) && nzchar(st$file)) {
        cur <- review_states()
        cur[[st$file]] <- st
        review_states(cur)
      }
    })
    current_review_record <- function(note = "") {
      ch <- changed_val()
      cp <- if (has_checkpoint) checkpoint_info(repo) else NULL
      build_review_record(repo, ch$files, ch$source, review_states(), review_actions(),
                          note = note, checkpoint = cp)
    }
    shiny::observeEvent(input$review, {
      rec <- current_review_record()
      s <- rec$summary
      stat_box <- function(num, lbl) {
        htmltools::div(class = "wdg-rev-stat",
                       htmltools::div(class = "wdg-rev-num", num),
                       htmltools::div(class = "wdg-rev-lbl", lbl))
      }
      rows <- lapply(rec$files, function(f) {
        rev_lbl <- if (isTRUE(f$reviewed)) "\u2713 Reviewed" else if (isTRUE(f$inspected)) "In progress" else "Not opened"
        kept_lbl <- if (isTRUE(f$inspected)) paste0(f$blocks_kept, "/", f$blocks_total) else "-"
        htmltools::tags$tr(
          htmltools::tags$td(if (nzchar(f$status)) f$status else "-"),
          htmltools::tags$td(htmltools::tags$code(f$path)),
          htmltools::tags$td(rev_lbl),
          htmltools::tags$td(kept_lbl),
          htmltools::tags$td(f$blocks_undone),
          htmltools::tags$td(if (f$high_risk_count > 0L) paste0(f$risk_count, " (", f$high_risk_count, " high)") else f$risk_count)
        )
      })
      tbl <- if (length(rows)) {
        htmltools::tags$table(
          class = "wdg-rev-tbl",
          htmltools::tags$thead(htmltools::tags$tr(
            htmltools::tags$th("St"), htmltools::tags$th("File"), htmltools::tags$th("Progress"),
            htmltools::tags$th("Kept"), htmltools::tags$th("Undone"), htmltools::tags$th("Risks")
          )),
          htmltools::tags$tbody(rows)
        )
      } else {
        htmltools::p("No changed or inspected files yet.")
      }
      shiny::showModal(shiny::modalDialog(
        title = "Review progress & export",
        size = "l",
        easyClose = TRUE,
        htmltools::div(
          class = "wdg-rev-grid",
          stat_box(paste0(s$files_reviewed, " / ", s$files_total), "Files reviewed"),
          stat_box(s$blocks_kept, "Changes kept"),
          stat_box(s$blocks_undone, "Changes undone"),
          stat_box(if (s$high_risk_flags > 0L) paste0(s$risk_flags, " (", s$high_risk_flags, " high)") else s$risk_flags, "Risk flags"),
          stat_box(s$meaning_checks, "Meaning checks")
        ),
        tbl,
        shiny::textInput("review_note", "Reviewer note (optional)", width = "100%",
                         placeholder = "e.g. Verified citations and reverted chunk eval change"),
        footer = htmltools::tagList(
          shiny::actionButton("export_review_md", "Save Markdown (.md)", class = "btn-primary"),
          shiny::actionButton("export_review_json", "Save JSON (.json)", class = "btn-outline-secondary"),
          shiny::modalButton("Close")
        )
      ))
    })
    shiny::observeEvent(input$export_review_md, {
      save_review_from_gadget(current_review_record(input$review_note %||% ""), repo, "markdown")
      shiny::removeModal()
    })
    shiny::observeEvent(input$export_review_json, {
      save_review_from_gadget(current_review_record(input$review_note %||% ""), repo, "json")
      shiny::removeModal()
    })
    shiny::observeEvent(input$diff_meaning_download, {
      res <- tryCatch({ meaning_model_download(quiet = TRUE); NULL },
                      error = function(e) conditionMessage(e))
      session$sendCustomMessage("worddiff-meaning",
                                list(id = "diff", status = if (is.null(res)) "ready" else "failed", message = res))
    })
    shiny::observeEvent(input$save, save_from_gadget(payload(), repo, input$file))
    shiny::observeEvent(input$popout, {
      active_sessions$handoff <- list(
        file = input$file,
        base = input$base,
        compare = input$compare,
        theirs = input$theirs,
        three = isTRUE(input$three),
        open_changed = isTRUE(drawer_open())
      )
      url <- session_url(session$clientData)
      opened <- !is.null(url) && isTRUE(tryCatch({
        utils::browseURL(url)
        TRUE
      }, error = function(e) FALSE))
      if (opened) {
        shiny::showNotification(
          "Opened in browser. You can close this window; the browser tab stays active until you close it or click Done.",
          duration = 6
        )
      } else {
        session$sendCustomMessage("wdg-popout", list(url = url %||% ""))
      }
    })
    shiny::observeEvent(input$done, close())
    shiny::observeEvent(input$diff_close, close())
    session$onSessionEnded(function() {
      active_sessions$n <- max(0L, active_sessions$n - 1L)
      if (active_sessions$n == 0L) shiny::stopApp(invisible(NULL))
    })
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

save_review_from_gadget <- function(record, repo, format = c("markdown", "json")) {
  format <- match.arg(format)
  ext <- if (format == "markdown") ".md" else ".json"
  stamp <- format(Sys.Date(), "%Y-%m-%d")
  fname <- paste0("worddiff-review-", stamp, ext)
  default <- file.path(repo, fname)
  filter <- if (format == "markdown") "Markdown files (*.md)" else "JSON files (*.json)"
  path <- if (rs_has("selectFile")) {
    rstudioapi::selectFile(caption = "Save review record", label = "Save", path = default,
                           filter = filter, existing = FALSE)
  } else {
    file.path(tempdir(), fname)
  }
  if (is.null(path) || !nzchar(path)) return(invisible())
  if (!grepl(paste0("\\", ext, "$"), path, ignore.case = TRUE)) path <- paste0(path, ext)
  write_review_record(record, path, format = format)
  shiny::showNotification(paste("Saved review record to", path))
  invisible(path)
}
