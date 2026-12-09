test_that("split_lines_exact matches JS splitLines edge cases", {
  expect_equal(split_lines_exact(NULL), character(0))
  expect_equal(split_lines_exact(""), character(0))
  expect_equal(split_lines_exact("\n"), "")
  expect_equal(split_lines_exact("\n\n"), c("", ""))
  expect_equal(split_lines_exact("a\n"), "a")
  expect_equal(split_lines_exact("a"), "a")
  expect_equal(split_lines_exact("a\n\n"), c("a", ""))
  expect_equal(split_lines_exact("a\r\nb\r\n"), c("a", "b"))
  expect_equal(split_lines_exact("a\nb\n\nc"), c("a", "b", "", "c"))
})

test_that("apply_hunk_revert reverts modify, insert and delete blocks while preserving line endings", {
  dir <- withr::local_tempdir()
  f <- file.path(dir, "doc.qmd")

  # CRLF with trailing newline
  writeBin(charToRaw("line 1\r\nNEW 2\r\nline 3\r\nextra\r\nline 4\r\n"), f)
  r1 <- apply_hunk_revert(dir, "doc.qmd", b_start = 1L, b_end = 2L,
                          expected = "NEW 2", replacement = "old 2")
  expect_true(r1$ok)
  expect_true(r1$prev_existed)
  expect_identical(readBin(f, "raw", 1e5),
                   charToRaw("line 1\r\nold 2\r\nline 3\r\nextra\r\nline 4\r\n"))

  # Pure insertion reverted to empty
  r2 <- apply_hunk_revert(dir, "doc.qmd", b_start = 3L, b_end = 4L,
                          expected = "extra", replacement = character(0))
  expect_true(r2$ok)
  expect_identical(readBin(f, "raw", 1e5),
                   charToRaw("line 1\r\nold 2\r\nline 3\r\nline 4\r\n"))

  # Pure deletion re-inserted
  r3 <- apply_hunk_revert(dir, "doc.qmd", b_start = 4L, b_end = 4L,
                          expected = character(0), replacement = "line 5")
  expect_true(r3$ok)
  expect_identical(readBin(f, "raw", 1e5),
                   charToRaw("line 1\r\nold 2\r\nline 3\r\nline 4\r\nline 5\r\n"))

  # Exact byte-level snapshot restore
  u <- restore_file_snapshot(dir, "doc.qmd", r1$prev_raw, r1$prev_existed)
  expect_true(u$ok)
  expect_identical(readBin(f, "raw", 1e5), r1$prev_raw)

  # File without trailing newline keeps no trailing newline
  f2 <- file.path(dir, "nonl.R")
  writeBin(charToRaw("a <- 1\nb <- 9"), f2)
  r4 <- apply_hunk_revert(dir, "nonl.R", b_start = 1L, b_end = 2L,
                          expected = "b <- 9", replacement = "b <- 2")
  expect_true(r4$ok)
  expect_identical(readBin(f2, "raw", 1e5), charToRaw("a <- 1\nb <- 2"))
})

test_that("apply_hunk_revert guards against stale files and path traversal, and restores deleted files", {
  dir <- withr::local_tempdir()
  f <- file.path(dir, "notes.md")
  writeBin(charToRaw("alpha\nbeta\n"), f)

  # Stale expected lines are rejected without modifying disk
  stale <- apply_hunk_revert(dir, "notes.md", b_start = 1L, b_end = 2L,
                             expected = "WRONG", replacement = "gamma")
  expect_false(stale$ok)
  expect_match(stale$message, "changed on disk")
  expect_identical(readBin(f, "raw", 1e5), charToRaw("alpha\nbeta\n"))

  # Path traversal is rejected
  esc <- apply_hunk_revert(dir, "../outside.txt", b_start = 0L, b_end = 0L,
                           expected = character(0), replacement = "x")
  expect_false(esc$ok)
  expect_match(esc$message, "escapes")

  # Restoring a deleted file creates it, and snapshot restore removes it again
  rest <- apply_hunk_revert(dir, "sub/gone.qmd", b_start = 0L, b_end = 0L,
                            expected = character(0), replacement = c("# Restored", "text"),
                            absent_side = TRUE)
  expect_true(rest$ok)
  expect_false(rest$prev_existed)
  expect_true(file.exists(file.path(dir, "sub", "gone.qmd")))
  expect_identical(readBin(file.path(dir, "sub", "gone.qmd"), "raw", 1e5),
                   charToRaw("# Restored\ntext\n"))

  undone <- restore_file_snapshot(dir, "sub/gone.qmd", rest$prev_raw, rest$prev_existed)
  expect_true(undone$ok)
  expect_false(file.exists(file.path(dir, "sub", "gone.qmd")))
})
