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
  read_raw_retry(out, size)
}

# On Windows, a freshly written temp file from system2() can briefly fail with
# Permission denied (antivirus/minifilter lock); retry a few times.
read_raw_retry <- function(path, size, tries = 5L) {
  for (i in seq_len(tries)) {
    res <- tryCatch(readBin(path, "raw", size), error = function(e) e)
    if (!inherits(res, "error")) return(res)
    if (i == tries) stop(res)
    Sys.sleep(0.02 * i)
  }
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
  x <- sub("\r$", "", x)
  x[nzchar(x)]
}

# Convert MSYS2 (/d/foo) or Cygwin (/cygdrive/d/foo) paths returned by Windows
# git (e.g. Rtools/MSYS2 git on win-builder) into native Windows paths (D:/foo).
fix_git_path <- function(p, os_type = .Platform$OS.type) {
  p <- sub("\r$", "", p)
  if (!identical(os_type, "windows")) return(p)
  if (grepl("^/cygdrive/[A-Za-z](/|$)", p)) {
    rest <- substr(p, 12L, nchar(p))
    return(paste0(toupper(substr(p, 11L, 11L)), ":", if (nzchar(rest)) rest else "/"))
  }
  if (grepl("^/[A-Za-z](/|$)", p) && !dir.exists(p) && !file.exists(p)) {
    rest <- substr(p, 3L, nchar(p))
    cand <- paste0(toupper(substr(p, 2L, 2L)), ":", if (nzchar(rest)) rest else "/")
    if (dir.exists(cand) || file.exists(cand)) return(cand)
  }
  p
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
  normalizePath(fix_git_path(r[1]), winslash = "/", mustWork = FALSE)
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
             lines = integer(0), ai = character(0), stringsAsFactors = FALSE)
}

# Identify commits authored or co-authored by an AI assistant from standard git
# trailers, known bot identities, or generation footers. Returns a short label
# ("Claude", "Copilot", "Cursor", "Codex", "Aider", "Gemini", "Devin", "AI") or "".
detect_ai_commit <- function(author = "", email = "", subject = "", body = "") {
  author <- tolower(trimws(author %||% ""))
  email <- tolower(trimws(email %||% ""))
  body <- body %||% ""
  lines <- strsplit(body, "\r?\n")[[1]]
  trailers <- tolower(lines[grepl("^\\s*(co-authored-by|generated-by|assisted-by|ai-assisted)\\s*:", lines, ignore.case = TRUE)])
  tr <- paste(trailers, collapse = "\n")
  low_body <- tolower(body)

  match_tool <- function(text, strict_names = FALSE) {
    if (!nzchar(text)) return("")
    if (grepl("noreply@anthropic\\.com|claude\\[bot\\]|claude\\s+(code|opus|sonnet|haiku|bot|ai|[0-9])", text)) return("Claude")
    if (!strict_names && grepl("^claude$", text)) return("Claude")
    if (grepl("copilot@github\\.com|copilot-swe-agent|github-copilot|copilot\\[bot\\]|\\bcopilot\\b", text)) return("Copilot")
    if (grepl("cursoragent@cursor\\.com|cursor\\[bot\\]|\\bcursor\\s+agent\\b", text)) return("Cursor")
    if (grepl("codex@openai\\.com|openai\\s+codex|codex\\[bot\\]", text)) return("Codex")
    if (grepl("aider@aider\\.chat|aider\\[bot\\]|\\baider\\b", text)) return("Aider")
    if (grepl("gemini-code-assist|gemini\\[bot\\]|gemini\\s+(cli|code|[0-9])|\\bantigravity\\b", text)) return("Gemini")
    if (grepl("devin-ai-integration|devin\\[bot\\]|\\bdevin\\s+ai\\b", text)) return("Devin")
    if (grepl("windsurf|codeium|cline\\[bot\\]|roo-code|amazon-q|junie\\[bot\\]", text)) return("AI")
    ""
  }

  # 1. Explicit git trailers (Co-Authored-By, Generated-By, Assisted-By, AI-Assisted)
  if (length(trailers)) {
    hit <- match_tool(tr, strict_names = TRUE)
    if (nzchar(hit)) return(hit)
    if (any(grepl("^\\s*(generated-by|assisted-by|ai-assisted)\\s*:", trailers))) return("AI")
  }

  # 2. Direct AI author identity (bot name or known assistant email)
  if (grepl("noreply@anthropic\\.com", email) || grepl("^claude(\\[bot\\]|\\s+code)?$", author)) return("Claude")
  if (grepl("copilot@github\\.com|copilot-swe-agent|github-copilot", paste(author, email))) return("Copilot")
  if (grepl("cursoragent@cursor\\.com", email) || grepl("^cursor(\\s+agent|\\[bot\\])?$", author)) return("Cursor")
  if (grepl("codex@openai\\.com", email) || grepl("^openai\\s+codex$", author)) return("Codex")
  if (grepl("aider@aider\\.chat", email) || grepl("^aider$", author)) return("Aider")
  if (grepl("gemini-code-assist", paste(author, email))) return("Gemini")
  if (grepl("devin-ai-integration", paste(author, email))) return("Devin")

  # 3. Generation footers in the commit body
  if (grepl("generated\\s+(with|by)\\s+\\[?claude\\s+code", low_body)) return("Claude")
  if (grepl("generated\\s+(with|by)\\s+(github\\s+)?copilot", low_body)) return("Copilot")
  if (grepl("generated\\s+(with|by)\\s+cursor", low_body)) return("Cursor")
  if (grepl("generated\\s+(with|by)\\s+(openai\\s+)?codex", low_body)) return("Codex")
  if (grepl("generated\\s+(with|by)\\s+aider", low_body)) return("Aider")
  ""
}

#' Commits that touched a file, newest first
#'
#' Follows renames, and records the path the file had at each commit.
#' @noRd
git_commits <- function(file, repo = ".", max = 500, follow = TRUE) {
  args <- c("log", if (follow) c("--follow", "-M"), "-z", paste0("-n", max),
            "--format=%x1e%H%x1f%h%x1f%at%x1f%an%x1f%s%x1f%ae%x1f%b", "--numstat", "--", file)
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
    if (length(f) < 7) f <- c(f, rep("", 7 - length(f)))
    body <- if (length(f) > 7) paste(f[7:length(f)], collapse = "\037") else f[7]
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
    ai <- detect_ai_commit(f[4], f[6], f[5], body)
    data.frame(sha = f[1], short = f[2], time = as.numeric(f[3]), author = f[4],
               subject = f[5], path = path, lines = lines, ai = ai, stringsAsFactors = FALSE)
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

#' Read a file's raw bytes at a ref
#'
#' `ref` is a commit, branch or tag, or one of `"WORKTREE"` (the file on
#' disk), `"INDEX"` (staged), `"CHECKPOINT"` (see [checkpoint()]), or
#' `":1"`, `":2"`, `":3"` (merge stages).
#' Returns NULL when the file does not exist there.
#' @noRd
git_read_raw <- function(ref, path, repo = ".") {
  if (identical(ref, "WORKTREE")) {
    f <- file.path(repo, path)
    if (!file.exists(f) || dir.exists(f)) return(NULL)
    sz <- file.size(f)
    if (is.na(sz) || sz == 0) return(raw(0))
    return(read_raw_retry(f, sz))
  }
  if (identical(ref, "CHECKPOINT")) ref <- CHECKPOINT_REF
  spec <- if (identical(ref, "INDEX")) {
    paste0(":", path)
  } else if (grepl("^:[123]$", ref)) {
    paste0(ref, ":", path)
  } else {
    paste0(ref, ":", path)
  }
  git_raw(c("cat-file", "blob", spec), repo, allow_fail = TRUE)
}

#' Read a file's text at a ref
#'
#' `ref` is a commit, branch or tag, or one of `"WORKTREE"` (the file on
#' disk), `"INDEX"` (staged), `"CHECKPOINT"` (see [checkpoint()]), or
#' `":1"`, `":2"`, `":3"` (merge stages).
#' Returns NULL when the file does not exist there, NA for binary files.
#' @noRd
git_read <- function(ref, path, repo = ".") {
  raw_to_text(git_read_raw(ref, path, repo))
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

# One-line summary of any commit-ish: short sha, time, author, subject, ai.
git_describe <- function(ref, repo = ".") {
  txt <- git_text(c("log", "-1", "--format=%h%x1f%at%x1f%an%x1f%s%x1f%ae%x1f%b", ref, "--"), repo,
                  allow_fail = TRUE)
  if (is.null(txt) || !nzchar(txt)) return(NULL)
  f <- strsplit(txt, "\037", fixed = TRUE)[[1]]
  if (length(f) < 6) f <- c(f, rep("", 6 - length(f)))
  body <- if (length(f) > 6) paste(f[6:length(f)], collapse = "\037") else f[6]
  list(short = f[1], time = as.numeric(f[2]), author = f[3], subject = f[4],
       ai = detect_ai_commit(f[3], f[5], f[4], body))
}

# Working-tree and staged files changed since HEAD (tracked and untracked).
git_changed_files <- function(repo = ".") {
  empty <- data.frame(status = character(0), path = character(0), stringsAsFactors = FALSE)
  x <- git_text(c("status", "--porcelain", "-z", "--untracked-files=all"), repo, allow_fail = TRUE)
  if (is.null(x) || !nzchar(x)) return(empty)
  toks <- strsplit(x, "\035", fixed = TRUE)[[1]]
  toks <- toks[nzchar(toks)]
  if (!length(toks)) return(empty)
  status <- character(0); path <- character(0)
  i <- 1L
  while (i <= length(toks)) {
    rec <- toks[i]
    if (nchar(rec) < 4) { i <- i + 1L; next }
    xy <- substr(rec, 1, 2)
    p <- substr(rec, 4, nchar(rec))
    x1 <- substr(xy, 1, 1); y1 <- substr(xy, 2, 2)
    if (xy == "??") {
      s <- "A"
    } else if (x1 %in% c("R", "C") || y1 %in% c("R", "C")) {
      s <- if (x1 %in% c("R", "C")) x1 else y1
      i <- i + 1L                       # skip original path token in -z format
    } else if (x1 == "D" || y1 == "D") {
      s <- "D"
    } else if (x1 == "A") {
      s <- "A"
    } else {
      s <- "M"
    }
    status <- c(status, s); path <- c(path, p)
    i <- i + 1L
  }
  data.frame(status = status, path = path, stringsAsFactors = FALSE)
}
