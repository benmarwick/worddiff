skip_if_no_git <- function() {
  testthat::skip_if(!nzchar(Sys.which("git")), "git is not available")
}

run_git <- function(dir, ..., date = "2026-01-05T10:00:00") {
  withr::with_envvar(
    c(GIT_AUTHOR_NAME = "Test Author", GIT_AUTHOR_EMAIL = "test@example.org",
      GIT_COMMITTER_NAME = "Test Author", GIT_COMMITTER_EMAIL = "test@example.org",
      GIT_AUTHOR_DATE = date, GIT_COMMITTER_DATE = date),
    out <- system2("git", shQuote(c("-C", dir, ...)), stdout = TRUE, stderr = TRUE)
  )
  status <- attr(out, "status")
  if (!is.null(status) && status != 0) stop(paste(out, collapse = "\n"))
  invisible(out)
}

# A repository with three commits to analysis/ch.qmd, the last renaming it to
# analysis/chapter.qmd, plus an R script.
make_repo <- function(env = parent.frame()) {
  dir <- withr::local_tempdir(.local_envir = env)
  run_git(dir, "init", "-q")
  dir.create(file.path(dir, "analysis"))
  writeLines(c("# Title", "", "We sampled 40 sites in 2019."), file.path(dir, "analysis", "ch.qmd"))
  writeLines("x <- 1", file.path(dir, "fit.R"))
  run_git(dir, "add", "-A")
  run_git(dir, "commit", "-q", "-m", "First draft", date = "2026-01-05T10:00:00")
  writeLines(c("# Title", "", "We sampled 42 sites in 2019 and 2020."), file.path(dir, "analysis", "ch.qmd"))
  run_git(dir, "commit", "-q", "-a", "-m", "Add 2020 season", date = "2026-02-10T10:00:00")
  run_git(dir, "mv", "analysis/ch.qmd", "analysis/chapter.qmd")
  run_git(dir, "commit", "-q", "-m", "Rename chapter", date = "2026-03-15T10:00:00")
  normalizePath(dir, winslash = "/")
}
