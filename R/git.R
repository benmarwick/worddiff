# Git access through the git command line.
#
# Every call goes through git_raw(), which runs git with stdout written to a
# temporary file and read back as raw bytes, so file contents arrive exactly
# as stored (line endings, final newline and encoding untouched).

git_exe <- function() {
  exe <- Sys.which("git")
  if (!nzchar(exe)) {
    stop("worddiff needs git on your PATH. Install it from https://git-scm.com/.",
         call. = FALSE)
  }
  unname(exe)
}

git_raw <- function(args, repo = ".", allow_fail = FALSE) {
  out <- tempfile("worddiff-out-")
  err <- tempfile("worddiff-err-")
  on.exit(unlink(c(out, err)), add = TRUE)
  status <- suppressWarnings(
    system2(git_exe(), shQuote(c("-C", repo, args)), stdout = out, stderr = err)
  )
  if (!identical(as.integer(status), 0L)) {
    if (allow_fail) return(NULL)
    msg <- if (file.exists(err)) paste(readLines(err, warn = FALSE), collapse = "\n") else ""
    stop("git ", args[1], " failed: ", msg, call. = FALSE)
  }
  size <- file.size(out)
  if (is.na(size) || size == 0) return(raw(0))
  readBin(out, "raw", size)
}

# Raw output as a single UTF-8 string, NULs turned into \035 for splitting.
git_text <- function(args, repo = ".", allow_fail = FALSE) {
  r <- git_raw(args, repo, allow_fail)
  if (is.null(r)) return(NULL)
  if (!length(r)) return("")
  r[r == as.raw(0)] <- as.raw(0x1d)
  x <- rawToChar(r)
  Encoding(x) <- "UTF-8"
  x
}

git_lines <- function(args, repo = ".", allow_fail = FALSE) {
  x <- git_text(args, repo, allow_fail)
  if (is.null(x)) return(NULL)
  x <- strsplit(x, "\n", fixed = TRUE)[[1]]
  x[nzchar(x)]
}

#' Find the root of the git repository containing a path
#' @noRd
git_root <- function(path = ".") {
  dir <- if (dir.exists(path)) path else dirname(path)
  r <- git_lines(c("rev-parse", "--show-toplevel"), repo = dir, allow_fail = TRUE)
  if (is.null(r) || !length(r)) {
    stop("Not a git repository: ", normalizePath(dir, mustWork = FALSE),
         ". Run usethis::use_git() to start one.", call. = FALSE)
  }
  normalizePath(r[1], winslash = "/", mustWork = FALSE)
}

# Path of `file` relative to the repository root, with forward slashes.
rel_path <- function(file, root) {
  if (is.null(file) || !nzchar(file)) return(NULL)
  full <- normalizePath(file, winslash = "/", mustWork = FALSE)
  root <- normalizePath(root, winslash = "/", mustWork = FALSE)
  prefix <- paste0(root, "/")
  if (startsWith(tolower(full), tolower(prefix))) {
    return(substr(full, nchar(prefix) + 1, nchar(full)))
  }
  gsub("\\\\", "/", file)
}

empty_commits <- function() {
  data.frame(sha = character(0), short = character(0), time = numeric(0),
             author = character(0), subject = character(0), path = character(0),
             lines = integer(0), stringsAsFactors = FALSE)
}

#' Commits that touched a file, newest first
#'
#' Follows renames, and records the path the file had at each commit.
#' @noRd
git_commits <- function(file, repo = ".", max = 500, follow = TRUE) {
  args <- c("log", if (follow) c("--follow", "-M"), "-z", paste0("-n", max),
            "--format=%x1e%H%x1f%h%x1f%at%x1f%an%x1f%s", "--numstat", "--", file)
  txt <- git_text(args, repo, allow_fail = TRUE)
  if (is.null(txt) || !nzchar(txt)) return(empty_commits())
  recs <- strsplit(txt, "\036", fixed = TRUE)[[1]]
  recs <- recs[nzchar(recs)]
  rows <- lapply(recs, function(rec) {
    pos <- regexpr("\035", rec, fixed = TRUE)
    head <- if (pos > 0) substr(rec, 1, pos - 1) else rec
    rest <- if (pos > 0) substr(rec, pos + 1, nchar(rec)) else ""
    rest <- sub("^\n", "", rest)
    f <- strsplit(head, "\037", fixed = TRUE)[[1]]
    f <- c(f, rep("", 5 - length(f)))
    toks <- strsplit(rest, "\035", fixed = TRUE)[[1]]
    path <- file
    lines <- 0L
    if (length(toks) && grepl("^[0-9-]+\t[0-9-]+\t", toks[1])) {
      ns <- strsplit(toks[1], "\t", fixed = TRUE)[[1]]
      n <- suppressWarnings(as.integer(ns[1:2]))
      lines <- as.integer(sum(n, na.rm = TRUE))
      if (length(ns) >= 3 && nzchar(ns[3])) {
        path <- ns[3]
      } else if (length(toks) >= 3) {
        path <- toks[3]                 # rename: new path at this commit
      }
    }
    data.frame(sha = f[1], short = f[2], time = as.numeric(f[3]), author = f[4],
               subject = f[5], path = path, lines = lines, stringsAsFactors = FALSE)
  })
  do.call(rbind, rows)
}

#' Branches and tags, most recently committed first
#' @noRd
git_refs <- function(repo = ".") {
  x <- git_lines(c("for-each-ref", "--sort=-committerdate",
                   "--format=%(refname:short)%1f%(objectname:short)%1f%(committerdate:unix)%1f%(subject)",
                   "refs/heads", "refs/remotes", "refs/tags"), repo, allow_fail = TRUE)
  if (is.null(x) || !length(x)) {
    return(data.frame(name = character(0), short = character(0), time = numeric(0),
                      subject = character(0), stringsAsFactors = FALSE))
  }
  f <- strsplit(x, "\037", fixed = TRUE)
  f <- lapply(f, function(v) c(v, rep("", 4 - length(v))))
  out <- data.frame(name = vapply(f, `[`, "", 1), short = vapply(f, `[`, "", 2),
                    time = suppressWarnings(as.numeric(vapply(f, `[`, "", 3))),
                    subject = vapply(f, `[`, "", 4), stringsAsFactors = FALSE)
  out[!grepl("/HEAD$", out$name) & out$name != "HEAD", , drop = FALSE]
}

#' Files in the working tree (tracked and untracked, not ignored), or at a ref
#' @noRd
git_files <- function(repo = ".", ref = NULL) {
  args <- if (is.null(ref)) {
    c("ls-files", "--cached", "--others", "--exclude-standard", "-z")
  } else {
    c("ls-tree", "-r", "--name-only", "-z", ref)
  }
  x <- git_text(args, repo, allow_fail = TRUE)
  if (is.null(x)) return(character(0))
  x <- strsplit(x, "\035", fixed = TRUE)[[1]]
  sort(unique(x[nzchar(x)]))
}

# Decode raw bytes to text; NA for binary content.
raw_to_text <- function(r, max_bytes = 10e6) {
  if (is.null(r)) return(NULL)
  if (!length(r)) return("")
  if (length(r) > max_bytes) return(structure(NA_character_, reason = "too large"))
  if (any(r == as.raw(0))) return(structure(NA_character_, reason = "binary"))
  x <- rawToChar(r)
  Encoding(x) <- "UTF-8"
  if (!validUTF8(x)) {
    x <- iconv(rawToChar(r), from = "latin1", to = "UTF-8")
    attr(x, "note") <- "not valid UTF-8; shown as Latin-1"
  }
  x
}

#' Read a file's text at a ref
#'
#' `ref` is a commit, branch or tag, or one of `"WORKTREE"` (the file on
#' disk), `"INDEX"` (staged), `"CHECKPOINT"` (see [checkpoint()]), or
#' `":1"`, `":2"`, `":3"` (merge stages).
#' Returns NULL when the file does not exist there, NA for binary files.
#' @noRd
git_read <- function(ref, path, repo = ".") {
  if (identical(ref, "WORKTREE")) {
    f <- file.path(repo, path)
    if (!file.exists(f) || dir.exists(f)) return(NULL)
    return(raw_to_text(readBin(f, "raw", file.size(f))))
  }
  if (identical(ref, "CHECKPOINT")) ref <- CHECKPOINT_REF
  spec <- if (identical(ref, "INDEX")) {
    paste0(":", path)
  } else if (grepl("^:[123]$", ref)) {
    paste0(ref, ":", path)
  } else {
    paste0(ref, ":", path)
  }
  raw_to_text(git_raw(c("cat-file", "blob", spec), repo, allow_fail = TRUE))
}

#' Is a merge in progress, and which files conflict?
#' @noRd
git_merge_state <- function(repo = ".") {
  head <- git_lines(c("rev-parse", "-q", "--verify", "MERGE_HEAD"), repo, allow_fail = TRUE)
  active <- !is.null(head) && length(head) > 0
  conflicted <- character(0)
  if (active) {
    x <- git_text(c("diff", "--name-only", "--diff-filter=U", "-z"), repo, allow_fail = TRUE)
    if (!is.null(x)) {
      conflicted <- strsplit(x, "\035", fixed = TRUE)[[1]]
      conflicted <- conflicted[nzchar(conflicted)]
    }
  }
  list(active = active, conflicted = conflicted)
}

git_merge_base <- function(a, b, repo = ".") {
  x <- git_lines(c("merge-base", a, b), repo, allow_fail = TRUE)
  if (is.null(x) || !length(x)) NA_character_ else x[1]
}

git_head_branch <- function(repo = ".") {
  x <- git_lines(c("rev-parse", "--abbrev-ref", "HEAD"), repo, allow_fail = TRUE)
  if (is.null(x) || !length(x)) NA_character_ else x[1]
}

git_upstream <- function(repo = ".") {
  x <- git_lines(c("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"), repo,
                 allow_fail = TRUE)
  if (is.null(x) || !length(x)) NA_character_ else x[1]
}

# One-line summary of any commit-ish: short sha, time, author, subject.
git_describe <- function(ref, repo = ".") {
  x <- git_lines(c("log", "-1", "--format=%h%x1f%at%x1f%an%x1f%s", ref, "--"), repo,
                 allow_fail = TRUE)
  if (is.null(x) || !length(x)) return(NULL)
  f <- strsplit(x[1], "\037", fixed = TRUE)[[1]]
  f <- c(f, rep("", 4 - length(f)))
  list(short = f[1], time = as.numeric(f[2]), author = f[3], subject = f[4])
}
