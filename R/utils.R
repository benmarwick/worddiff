`%||%` <- function(x, y) if (is.null(x) || length(x) == 0) y else x

named <- function(x, nms) {
  names(x) <- nms
  x
}

# Positron sets these environment variables in its R sessions.
is_positron <- function() {
  nzchar(Sys.getenv("POSITRON")) || nzchar(Sys.getenv("POSITRON_VERSION"))
}

rs_has <- function(fun) {
  tryCatch(rstudioapi::isAvailable() && rstudioapi::hasFun(fun), error = function(e) FALSE)
}

# "dark", "light", or "auto" (follow the operating system) outside the IDE.
ide_theme <- function() {
  if (!rs_has("getThemeInfo")) return("auto")
  dark <- tryCatch(isTRUE(rstudioapi::getThemeInfo()$dark), error = function(e) NA)
  if (is.na(dark)) "auto" else if (dark) "dark" else "light"
}

# Documents (vignettes, Quarto, R Markdown) follow the reader's theme;
# interactive use follows the IDE.
default_theme <- function() {
  if (isTRUE(getOption("knitr.in.progress"))) "auto" else ide_theme()
}

# Path of the document in the active editor tab, or NULL.
active_file <- function() {
  if (!rs_has("getSourceEditorContext")) return(NULL)
  p <- tryCatch(rstudioapi::getSourceEditorContext()$path, error = function(e) NULL)
  if (is.null(p) || !nzchar(p)) NULL else p
}

# Text in the editor when the file is open there with unsaved changes; else NULL.
editor_contents <- function(path) {
  if (!rs_has("getSourceEditorContext")) return(NULL)
  ctx <- tryCatch(rstudioapi::getSourceEditorContext(), error = function(e) NULL)
  if (is.null(ctx) || is.null(ctx$path) || !nzchar(ctx$path)) return(NULL)
  same <- identical(normalizePath(ctx$path, winslash = "/", mustWork = FALSE),
                    normalizePath(path, winslash = "/", mustWork = FALSE))
  if (!same) return(NULL)
  text <- paste(ctx$contents, collapse = "\n")
  disk <- if (file.exists(path)) raw_to_text(readBin(path, "raw", file.size(path))) else NULL
  norm <- function(x) sub("\n+$", "", gsub("\r\n?", "\n", x %||% ""))
  if (!is.null(disk) && identical(norm(text), norm(disk))) NULL else text
}

open_in_editor <- function(path, line = 1L) {
  if (rs_has("navigateToFile")) {
    rstudioapi::navigateToFile(path, line = line)
  } else {
    utils::file.edit(path)
  }
}

prefs_path <- function() {
  file.path(tools::R_user_dir("worddiff", which = "config"), "last.rds")
}

load_prefs <- function(repo) {
  p <- prefs_path()
  all <- if (file.exists(p)) tryCatch(readRDS(p), error = function(e) list()) else list()
  all[[repo]] %||% list()
}

save_prefs <- function(repo, value) {
  p <- prefs_path()
  tryCatch({
    dir.create(dirname(p), recursive = TRUE, showWarnings = FALSE)
    all <- if (file.exists(p)) tryCatch(readRDS(p), error = function(e) list()) else list()
    all[[repo]] <- value
    saveRDS(all, p)
  }, error = function(e) invisible(NULL))
}
