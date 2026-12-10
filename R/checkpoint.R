# Checkpoints: a snapshot of the working tree kept under refs/worddiff/,
# outside branches and the git index, so edits made after it (by you or an
# AI assistant) can be reviewed against it.

CHECKPOINT_REF <- "refs/worddiff/checkpoint"

# Run git with some environment variables set, restoring them afterwards.
# (system2()'s env argument is not honoured on Windows.)
git_with_env <- function(args, repo, env, allow_fail = FALSE) {
  old <- Sys.getenv(names(env), unset = NA, names = TRUE)
  on.exit({
    unset <- names(old)[is.na(old)]
    if (length(unset)) Sys.unsetenv(unset)
    keep <- old[!is.na(old)]
    if (length(keep)) do.call(Sys.setenv, as.list(keep))
  }, add = TRUE)
  do.call(Sys.setenv, as.list(env))
  git_lines(args, repo, allow_fail)
}

# Stop early when a CHECKPOINT ref is asked for but none is set.
need_checkpoint <- function(refs, repo) {
  if ("CHECKPOINT" %in% unlist(refs) && is.na(git_rev(CHECKPOINT_REF, repo))) {
    stop("No checkpoint in this repository. Run checkpoint() first.", call. = FALSE)
  }
}

git_rev <- function(ref, repo) {
  x <- git_lines(c("rev-parse", "-q", "--verify", paste0(ref, "^{commit}")), repo, allow_fail = TRUE)
  if (is.null(x) || !length(x)) NA_character_ else x[1]
}

#' Set a checkpoint before you, or an AI assistant, edit files
#'
#' `checkpoint()` takes a snapshot of every file in the working tree
#' (tracked and untracked, not ignored) and stores it as a commit under
#' `refs/worddiff/checkpoint`. Your branch, the staging area (git index) and
#' the files on disk are not changed, and the snapshot does not show up in
#' `git log` or get pushed.
#'
#' Afterwards, pick *Checkpoint* in the version dropdowns of [word_diff()],
#' or call `word_diff(base = "CHECKPOINT")`, to see everything changed since.
#' `checkpoint_files()` lists the files that differ. A new checkpoint
#' replaces the old one; earlier ones stay in the ref's reflog.
#'
#' @param message A note stored with the checkpoint.
#' @param repo A path inside the git repository.
#' @return `checkpoint()` returns the checkpoint's commit id, invisibly.
#'   `checkpoint_info()` returns a list (`sha`, `time`, `message`), or NULL
#'   when there is no checkpoint. `checkpoint_files()` returns a data frame
#'   with columns `status` (`"A"` added, `"M"` modified, `"D"` deleted, `"R"`
#'   renamed) and `path`. `checkpoint_remove()` returns TRUE if a checkpoint
#'   was removed, invisibly.
#' @examples
#' if (nzchar(Sys.which("git"))) {
#'   dir <- tempfile("checkpoint-example-")
#'   dir.create(dir)
#'   system2("git", c("-C", shQuote(dir), "init", "-q"))
#'   writeLines("We sampled 40 sites.", file.path(dir, "notes.md"))
#'   checkpoint(repo = dir)
#'   writeLines("We sampled 42 sites.", file.path(dir, "notes.md"))
#'   checkpoint_files(repo = dir)
#'   checkpoint_remove(repo = dir)
#'   unlink(dir, recursive = TRUE)
#' }
#' @export
checkpoint <- function(message = "worddiff checkpoint", repo = ".") {
  root <- git_root(repo)
  index <- gsub("\\\\", "/", tempfile("worddiff-index-"))
  on.exit(unlink(index), add = TRUE)
  head <- git_rev("HEAD", root)
  now <- format(Sys.time(), "%Y-%m-%dT%H:%M:%S%z")
  env <- c(GIT_INDEX_FILE = index,
           GIT_AUTHOR_NAME = "worddiff", GIT_AUTHOR_EMAIL = "worddiff@localhost",
           GIT_COMMITTER_NAME = "worddiff", GIT_COMMITTER_EMAIL = "worddiff@localhost",
           GIT_AUTHOR_DATE = now, GIT_COMMITTER_DATE = now)
  if (!is.na(head)) git_with_env(c("read-tree", head), root, env)
  git_with_env(c("add", "-A", "--", "."), root, env)
  tree <- git_with_env("write-tree", root, env)[1]
  sha <- git_with_env(c("commit-tree", tree, if (!is.na(head)) c("-p", head), "-m", message),
                      root, env)[1]
  git_lines(c("update-ref", "--create-reflog", "-m", message, CHECKPOINT_REF, sha), root)
  invisible(sha)
}

#' @rdname checkpoint
#' @export
checkpoint_info <- function(repo = ".") {
  root <- git_root(repo)
  sha <- git_rev(CHECKPOINT_REF, root)
  if (is.na(sha)) return(NULL)
  x <- git_lines(c("log", "-1", "--format=%ct%x1f%s", sha, "--"), root)
  f <- strsplit(x[1], "\037", fixed = TRUE)[[1]]
  list(sha = sha, time = as.POSIXct(as.numeric(f[1]), origin = "1970-01-01"),
       message = if (length(f) > 1) f[2] else "")
}

#' @rdname checkpoint
#' @export
checkpoint_files <- function(repo = ".") {
  root <- git_root(repo)
  empty <- data.frame(status = character(0), path = character(0), stringsAsFactors = FALSE)
  sha <- git_rev(CHECKPOINT_REF, root)
  need_checkpoint("CHECKPOINT", root)
  # Snapshot the working tree the same way, then compare the two trees, so
  # untracked files count and nothing real is touched.
  index <- gsub("\\\\", "/", tempfile("worddiff-index-"))
  on.exit(unlink(index), add = TRUE)
  env <- c(GIT_INDEX_FILE = index)
  git_with_env(c("read-tree", sha), root, env)
  git_with_env(c("add", "-A", "--", "."), root, env)
  tree <- git_with_env("write-tree", root, env)[1]
  x <- git_text(c("diff-tree", "-r", "-M", "--name-status", "-z", sha, tree), root)
  toks <- strsplit(x, "\035", fixed = TRUE)[[1]]
  toks <- toks[nzchar(toks)]
  if (!length(toks)) return(empty)
  status <- character(0); path <- character(0)
  i <- 1
  while (i <= length(toks)) {
    s <- substr(toks[i], 1, 1)
    if (s %in% c("R", "C")) {
      status <- c(status, s); path <- c(path, toks[i + 2]); i <- i + 3
    } else {
      status <- c(status, s); path <- c(path, toks[i + 1]); i <- i + 2
    }
  }
  data.frame(status = status, path = path, stringsAsFactors = FALSE)
}

#' @rdname checkpoint
#' @export
checkpoint_remove <- function(repo = ".") {
  root <- git_root(repo)
  if (is.na(git_rev(CHECKPOINT_REF, root))) return(invisible(FALSE))
  git_lines(c("update-ref", "-d", CHECKPOINT_REF), root)
  invisible(TRUE)
}

#' @rdname word_diff_addin
#' @export
checkpoint_addin <- function() {
  f <- active_file()
  sha <- checkpoint(repo = if (!is.null(f)) dirname(normalizePath(f, mustWork = FALSE)) else ".")
  message("worddiff checkpoint set (", substr(sha, 1, 7), "). ",
          "Pick 'Checkpoint' in Word diff to review changes made since.")
  invisible(sha)
}
