test_that("git_root finds the repository from a subdirectory", {
  skip_if_no_git()
  repo <- make_repo()
  expect_equal(git_root(file.path(repo, "analysis")), repo)
  expect_error(git_root(withr::local_tempdir()), "Not a git repository")
})

test_that("fix_git_path converts MSYS2 and Cygwin paths on Windows", {
  expect_equal(fix_git_path("/cygdrive/d/temp/repo", os_type = "windows"), "D:/temp/repo")
  expect_equal(fix_git_path("/cygdrive/c", os_type = "windows"), "C:/")
  expect_equal(fix_git_path("/tmp/repo", os_type = "unix"), "/tmp/repo")
  expect_equal(fix_git_path("/d/temp/repo\r", os_type = "unix"), "/d/temp/repo")
  if (.Platform$OS.type == "windows") {
    td <- normalizePath(tempdir(), winslash = "/", mustWork = TRUE)
    if (grepl("^[A-Za-z]:/", td)) {
      msys <- paste0("/", tolower(substr(td, 1L, 1L)), substr(td, 3L, nchar(td)))
      expect_equal(fix_git_path(msys, os_type = "windows"), td)
      expect_equal(fix_git_path(paste0(msys, "\r"), os_type = "windows"), td)
    }
  }
})

test_that("rel_path gives paths relative to the root", {
  expect_equal(rel_path("/a/b/c/d.qmd", "/a/b"), "c/d.qmd")
  expect_equal(rel_path("c/d.qmd", "/somewhere/else"), "c/d.qmd")
  expect_null(rel_path(NULL, "/a"))
})

test_that("git_commits lists commits newest first and follows renames", {
  skip_if_no_git()
  repo <- make_repo()
  cm <- git_commits("analysis/chapter.qmd", repo)
  expect_equal(cm$subject, c("Rename chapter", "Add 2020 season", "First draft"))
  expect_equal(cm$path, c("analysis/chapter.qmd", "analysis/ch.qmd", "analysis/ch.qmd"))
  expect_true(all(nchar(cm$sha) == 40))
  expect_equal(cm$lines[2], 2L)
  expect_equal(nrow(git_commits("no-such-file.qmd", repo)), 0)
})

test_that("git_read reads commits, the index and the working tree", {
  skip_if_no_git()
  repo <- make_repo()
  cm <- git_commits("analysis/chapter.qmd", repo)
  first <- git_read(cm$sha[3], cm$path[3], repo)
  expect_match(first, "40 sites in 2019", fixed = TRUE)
  expect_null(git_read(cm$sha[3], "analysis/chapter.qmd", repo))   # not there yet

  writeLines(c("# Title", "", "Edited on disk."), file.path(repo, "analysis", "chapter.qmd"))
  expect_match(git_read("WORKTREE", "analysis/chapter.qmd", repo), "Edited on disk", fixed = TRUE)
  expect_match(git_read("INDEX", "analysis/chapter.qmd", repo), "42 sites", fixed = TRUE)
  expect_null(git_read("WORKTREE", "missing.qmd", repo))
})

test_that("binary files are recognised", {
  skip_if_no_git()
  repo <- make_repo()
  writeBin(as.raw(c(0x89, 0x50, 0x4e, 0x47, 0x00, 0x01)), file.path(repo, "img.png"))
  x <- git_read("WORKTREE", "img.png", repo)
  expect_true(is.na(x))
  expect_equal(attr(x, "reason"), "binary")
})

test_that("git_files includes untracked files but not ignored ones", {
  skip_if_no_git()
  repo <- make_repo()
  writeLines("new", file.path(repo, "notes.md"))
  writeLines("secret", file.path(repo, "ignored.md"))
  writeLines("ignored.md", file.path(repo, ".gitignore"))
  f <- git_files(repo)
  expect_true(all(c("analysis/chapter.qmd", "fit.R", "notes.md") %in% f))
  expect_false("ignored.md" %in% f)
})

test_that("raw_to_text keeps line endings and falls back from invalid UTF-8", {
  expect_equal(raw_to_text(charToRaw("a\r\nb\r\n")), "a\r\nb\r\n")
  x <- raw_to_text(as.raw(c(0x63, 0x61, 0x66, 0xe9)))     # "caf\xe9" in Latin-1
  expect_equal(x, "café", ignore_attr = TRUE)
  expect_match(attr(x, "note"), "Latin-1")
  expect_equal(raw_to_text(raw(0)), "")
})

test_that("merge state, merge base and refs", {
  skip_if_no_git()
  repo <- make_repo()
  expect_false(git_merge_state(repo)$active)
  run_git(repo, "branch", "coauthor")
  refs <- git_refs(repo)
  expect_true("coauthor" %in% refs$name)
  head <- git_lines(c("rev-parse", "HEAD"), repo)
  expect_equal(git_merge_base("HEAD", "coauthor", repo), head)
  expect_true(is.na(git_upstream(repo)))
})

test_that("detect_ai_commit identifies AI trailers and bots without false positives", {
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Fix typo",
                                "Details.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"), "Claude")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Co-authored-by: GitHub Copilot <copilot@github.com>"), "Copilot")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Co-authored-by: Cursor Agent <cursoragent@cursor.com>"), "Cursor")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Co-authored-by: OpenAI Codex <codex@openai.com>"), "Codex")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Co-authored-by: aider <aider@aider.chat>"), "Aider")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Generated-By: Custom Tool"), "AI")
  expect_equal(detect_ai_commit("claude[bot]", "bot@example.com", "Auto edit", ""), "Claude")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Edit",
                                "Generated with [Claude Code](https://claude.ai)"), "Claude")

  # Human names that resemble tool names must not be flagged
  expect_equal(detect_ai_commit("Claude Shannon", "shannon@bell-labs.com", "Theory", ""), "")
  expect_equal(detect_ai_commit("Ben Marwick", "ben@uni.edu", "Draft",
                                "Co-Authored-By: Claude Shannon <shannon@bell-labs.com>"), "")
  expect_equal(detect_ai_commit("Devin Smith", "devin@uni.edu", "Methods", ""), "")
})

test_that("git_commits populates ai column and git_changed_files lists working-tree edits", {
  skip_if_no_git()
  repo <- make_repo()
  writeLines("x <- 2", file.path(repo, "fit.R"))
  run_git(repo, "commit", "-q", "-a",
          "-m", "AI edit",
          "-m", "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>",
          date = "2026-04-02T10:00:00")
  cm <- git_commits("fit.R", repo)
  expect_equal(cm$ai, c("Claude", ""))

  writeLines("x <- 3", file.path(repo, "fit.R"))
  writeLines("draft", file.path(repo, "notes.md"))
  unlink(file.path(repo, "analysis", "chapter.qmd"))
  cf <- git_changed_files(repo)
  cf <- cf[order(cf$path), ]
  expect_equal(cf$path, c("analysis/chapter.qmd", "fit.R", "notes.md"))
  expect_equal(cf$status, c("D", "M", "A"))
})
