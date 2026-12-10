state_of <- function(dir) {
  list(status = run_git(dir, "status", "--porcelain", "--untracked-files=all"),
       head = run_git(dir, "rev-parse", "HEAD"),
       branches = run_git(dir, "for-each-ref", "refs/heads"))
}

no_identity <- function(env = parent.frame()) {
  home <- withr::local_tempdir(.local_envir = env)
  withr::local_envvar(c(HOME = home, USERPROFILE = home, XDG_CONFIG_HOME = home,
                        GIT_CONFIG_NOSYSTEM = "1", GIT_CONFIG_GLOBAL = file.path(home, "none"),
                        EMAIL = NA, GIT_AUTHOR_NAME = NA, GIT_AUTHOR_EMAIL = NA,
                        GIT_COMMITTER_NAME = NA, GIT_COMMITTER_EMAIL = NA),
                      .local_envir = env)
}

test_that("checkpoint() leaves HEAD, index and files alone", {
  skip_if_no_git()
  dir <- make_repo()
  writeLines("x <- 2", file.path(dir, "fit.R"))                 # unstaged change
  writeLines("draft", file.path(dir, "new.md"))                 # untracked
  writeLines("secret", file.path(dir, "keys.txt"))
  writeLines("keys.txt", file.path(dir, ".gitignore"))
  run_git(dir, "add", ".gitignore")                             # staged
  before <- state_of(dir)
  idx <- readBin(file.path(dir, ".git", "index"), "raw", 1e6)

  sha <- checkpoint(repo = dir)
  expect_identical(readBin(file.path(dir, ".git", "index"), "raw", 1e6), idx)
  expect_match(sha, "^[0-9a-f]{40}$")
  expect_identical(state_of(dir), before)
  expect_identical(Sys.getenv("GIT_INDEX_FILE", unset = NA), NA_character_)

  expect_equal(gsub("\r", "", git_read("CHECKPOINT", "fit.R", dir), fixed = TRUE), "x <- 2\n")
  expect_equal(gsub("\r", "", git_read("CHECKPOINT", "new.md", dir), fixed = TRUE), "draft\n")
  expect_null(git_read("CHECKPOINT", "keys.txt", dir))         # ignored
  expect_equal(checkpoint_info(dir)$sha, sha)
  expect_equal(nrow(checkpoint_files(dir)), 0)
})

test_that("checkpoint_files() lists changes made since", {
  skip_if_no_git()
  dir <- make_repo()
  checkpoint(repo = dir)
  writeLines("x <- 3", file.path(dir, "fit.R"))
  writeLines("new", file.path(dir, "added.md"))
  unlink(file.path(dir, "analysis", "chapter.qmd"))
  f <- checkpoint_files(dir)
  f <- f[order(f$path), ]
  expect_equal(f$path, c("added.md", "analysis/chapter.qmd", "fit.R"))
  expect_equal(f$status, c("A", "D", "M"))

  pane <- pane_for_ref("CHECKPOINT", "fit.R", dir)
  expect_equal(pane$label, "Checkpoint")
  expect_equal(gsub("\r", "", pane$text, fixed = TRUE), "x <- 1\n")
})

test_that("a new checkpoint replaces the old one, and can be removed", {
  skip_if_no_git()
  dir <- make_repo()
  a <- checkpoint("first", repo = dir)
  writeLines("x <- 9", file.path(dir, "fit.R"))
  b <- checkpoint("second", repo = dir)
  expect_false(identical(a, b))
  expect_equal(checkpoint_info(dir)$message, "second")
  expect_equal(nrow(checkpoint_files(dir)), 0)
  expect_true(checkpoint_remove(dir))
  expect_null(checkpoint_info(dir))
  expect_false(checkpoint_remove(dir))
  expect_error(checkpoint_files(dir), "No checkpoint")
})

test_that("checkpoint() works with no commits and no git identity", {
  skip_if_no_git()
  no_identity()
  dir <- withr::local_tempdir()
  run_git(dir, "init", "-q")
  writeLines("hello", file.path(dir, "a.md"))
  sha <- checkpoint(repo = dir)
  expect_match(sha, "^[0-9a-f]{40}$")
  expect_equal(gsub("\r", "", git_read("CHECKPOINT", "a.md", dir)), "hello\n")
  st <- suppressWarnings(system2("git", c("-C", shQuote(dir), "rev-parse", "-q", "--verify", "HEAD"),
                stdout = TRUE, stderr = TRUE))
  expect_false(identical(attr(st, "status"), NULL))            # still no commits
})

test_that("the viewer offers the checkpoint only when one exists", {
  skip_if_no_git()
  dir <- make_repo()
  cm <- git_commits("fit.R", dir)
  refs <- git_refs(dir)
  merge <- list(active = FALSE)
  now <- function(cp) unlist(ref_choices(cm, refs, merge, "fit.R", checkpoint = cp)$Now)
  expect_false("CHECKPOINT" %in% now(FALSE))
  expect_true("CHECKPOINT" %in% now(TRUE))
  expect_false("CHECKPOINT" %in% git_refs(dir)$name)
  expect_error(diff_refs(file.path(dir, "fit.R"), base = "CHECKPOINT"), "No checkpoint")
  checkpoint(repo = dir)
  w <- diff_refs(file.path(dir, "fit.R"), base = "CHECKPOINT")
  expect_equal(w$x$panes[[1]]$label, "Checkpoint")
})
