# Safe working-tree edits for per-change undo and revert-undo in the gadget.

# Split text into lines identically to WorddiffEngine.splitLines() in JS.
split_lines_exact <- function(text) {
  if (is.null(text) || !length(text) || is.na(text) || !nzchar(text)) return(character(0))
  s <- gsub("\r\n|\r", "\n", text, perl = TRUE)
  if (endsWith(s, "\n")) s <- substr(s, 1L, nchar(s) - 1L)
  if (!nzchar(s)) return("")
  # Append one \n because R's strsplit() drops a single trailing empty element.
  strsplit(paste0(s, "\n"), "\n", fixed = TRUE)[[1]]
}

# Detect line endings (CRLF vs LF) and whether the file ended with a newline.
detect_line_style <- function(raw_bytes) {
  if (is.null(raw_bytes) || !length(raw_bytes)) {
    return(list(eol = "\n", trailing_nl = TRUE))
  }
  n <- length(raw_bytes)
  has_crlf <- n >= 2L && any(raw_bytes[-n] == as.raw(0x0d) & raw_bytes[-1L] == as.raw(0x0a))
  trailing_nl <- raw_bytes[n] == as.raw(0x0a)
  list(eol = if (has_crlf) "\r\n" else "\n", trailing_nl = trailing_nl)
}

join_lines_raw <- function(lines, eol = "\n", trailing_nl = TRUE) {
  if (!length(lines)) return(raw(0))
  txt <- paste(enc2utf8(lines), collapse = eol)
  if (isTRUE(trailing_nl)) txt <- paste0(txt, eol)
  charToRaw(txt)
}

as_lines_arg <- function(x) {
  if (is.null(x) || !length(x)) return(character(0))
  as.character(unlist(x, use.names = FALSE))
}

# Ensure a relative path resolves strictly inside repo (no traversal).
safe_repo_path <- function(repo, path) {
  if (is.null(path) || !is.character(path) || length(path) != 1L || !nzchar(path)) {
    stop("Invalid file path.", call. = FALSE)
  }
  root <- normalizePath(repo, winslash = "/", mustWork = TRUE)
  clean <- gsub("\\\\", "/", path)
  if (grepl("^(/|[A-Za-z]:)", clean)) stop("Path must be relative to the repository.", call. = FALSE)
  if (grepl("(^|/)\\.\\.(/|$)", clean)) stop("Path escapes the repository root.", call. = FALSE)
  full <- normalizePath(file.path(root, clean), winslash = "/", mustWork = FALSE)
  prefix <- paste0(sub("/+$", "", root), "/")
  if (!startsWith(tolower(full), tolower(prefix))) {
    stop("Path escapes the repository root.", call. = FALSE)
  }
  full
}

write_raw_file <- function(path, bytes) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  con <- file(path, open = "wb")
  on.exit(close(con), add = TRUE)
  if (length(bytes)) writeBin(bytes, con)
  invisible(TRUE)
}

# Revert a single diff block [b_start, b_end) (0-based, exclusive end) in the
# working-tree file on disk to `replacement`, after checking that disk lines
# still match `expected`. Returns previous bytes for one-click undo.
apply_hunk_revert <- function(repo, path, b_start, b_end, expected, replacement,
                              absent_side = FALSE) {
  full <- tryCatch(safe_repo_path(repo, path), error = function(e) e)
  if (inherits(full, "error")) return(list(ok = FALSE, message = conditionMessage(full)))
  exp_lines <- as_lines_arg(expected)
  rep_lines <- as_lines_arg(replacement)
  b_start <- as.integer(b_start)
  b_end <- as.integer(b_end)

  if (isTRUE(absent_side)) {
    if (file.exists(full)) {
      return(list(ok = FALSE, message = "The file already exists on disk. Refresh first."))
    }
    bytes <- join_lines_raw(rep_lines, eol = "\n", trailing_nl = TRUE)
    write_raw_file(full, bytes)
    return(list(ok = TRUE, path = path, prev_raw = NULL, prev_existed = FALSE))
  }

  if (!file.exists(full) || dir.exists(full)) {
    return(list(ok = FALSE, message = "The file no longer exists on disk. Refresh first."))
  }
  orig_raw <- read_raw_retry(full, file.size(full))
  cur_text <- raw_to_text(orig_raw)
  if (length(cur_text) == 1L && is.na(cur_text)) {
    return(list(ok = FALSE, message = "Cannot edit a binary or oversized file."))
  }
  cur_lines <- split_lines_exact(cur_text)
  n <- length(cur_lines)
  if (is.na(b_start) || is.na(b_end) || b_start < 0L || b_end < b_start || b_end > n) {
    return(list(ok = FALSE, message = "The file changed on disk. Refresh before undoing."))
  }
  cur_slice <- if (b_end > b_start) cur_lines[(b_start + 1L):b_end] else character(0)
  if (!identical(cur_slice, exp_lines)) {
    return(list(ok = FALSE, message = "The file changed on disk since this diff loaded. Refresh first."))
  }

  prefix <- if (b_start > 0L) cur_lines[seq_len(b_start)] else character(0)
  suffix <- if (b_end < n) cur_lines[(b_end + 1L):n] else character(0)
  new_lines <- c(prefix, rep_lines, suffix)
  style <- detect_line_style(orig_raw)
  new_raw <- join_lines_raw(new_lines, eol = style$eol, trailing_nl = style$trailing_nl)
  write_raw_file(full, new_raw)
  list(ok = TRUE, path = path, prev_raw = orig_raw, prev_existed = TRUE)
}

restore_file_snapshot <- function(repo, path, prev_raw, prev_existed) {
  full <- tryCatch(safe_repo_path(repo, path), error = function(e) e)
  if (inherits(full, "error")) return(list(ok = FALSE, message = conditionMessage(full)))
  if (isTRUE(prev_existed)) {
    write_raw_file(full, prev_raw %||% raw(0))
  } else if (file.exists(full)) {
    unlink(full)
  }
  list(ok = TRUE, path = path)
}
