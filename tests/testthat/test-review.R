test_that("file_is_reviewed checks substantive blocks kept", {
  expect_false(file_is_reviewed(NULL))
  expect_true(file_is_reviewed(list(totalBlocks = 0L, substantiveBlocks = 0L, keptCount = 0L)))
  expect_false(file_is_reviewed(list(totalBlocks = 3L, substantiveBlocks = 2L, keptCount = 1L)))
  expect_true(file_is_reviewed(list(totalBlocks = 3L, substantiveBlocks = 2L, keptCount = 2L)))
})

test_that("build_review_record, format_review_markdown and write_review_record produce complete records", {
  skip_if_no_git()
  repo <- make_repo()
  checkpoint("before Claude edits", repo = repo)
  cp <- checkpoint_info(repo)

  changed_df <- data.frame(
    status = c("M", "A"),
    path = c("analysis/chapter.qmd", "notes.md"),
    stringsAsFactors = FALSE
  )
  states <- list(
    "analysis/chapter.qmd" = list(
      file = "analysis/chapter.qmd",
      totalBlocks = 3L, substantiveBlocks = 2L, cosmeticBlocks = 1L,
      movedPairs = 0L, keptCount = 2L, meaningToCheck = 1L,
      risks = list(list(line = 8L, kind = "citation", severity = "high",
                        title = "Missing citation: @ghost2025",
                        detail = "Not found in refs.bib"))
    )
  )
  actions <- list(
    list(time = "2026-12-09T21:00:00Z", type = "undo_block", path = "analysis/chapter.qmd", line = 12L),
    list(time = "2026-12-09T21:01:00Z", type = "undo_block", path = "notes.md", line = 1L),
    list(time = "2026-12-09T21:02:00Z", type = "undo_revert", path = "notes.md", line = NA_integer_)
  )

  rec <- build_review_record(repo, changed_df, source = "checkpoint",
                             file_states = states, actions = actions,
                             note = "Checked Methods edits.", checkpoint = cp)
  expect_equal(rec$summary$files_total, 2L)
  expect_equal(rec$summary$files_inspected, 1L)
  expect_equal(rec$summary$files_reviewed, 1L)
  expect_equal(rec$summary$blocks_kept, 2L)
  expect_equal(rec$summary$blocks_undone, 1L)
  expect_equal(rec$summary$risk_flags, 1L)
  expect_equal(rec$summary$high_risk_flags, 1L)
  expect_equal(rec$checkpoint$message, "before Claude edits")

  md <- format_review_markdown(rec)
  expect_match(md, "# worddiff review record:", fixed = TRUE)
  expect_match(md, "1 of 2 files reviewed", fixed = TRUE)
  expect_match(md, "Checked Methods edits.", fixed = TRUE)
  expect_match(md, "Missing citation: @ghost2025", fixed = TRUE)
  expect_match(md, "Undid change", fixed = TRUE)
  expect_match(md, "`analysis/chapter.qmd`", fixed = TRUE)
  expect_match(md, "Not opened", fixed = TRUE)

  md_path <- withr::local_tempfile(fileext = ".md")
  json_path <- withr::local_tempfile(fileext = ".json")
  write_review_record(rec, md_path, "markdown")
  write_review_record(rec, json_path, "json")

  expect_true(file.exists(md_path) && file.size(md_path) > 0)
  parsed <- jsonlite::fromJSON(json_path, simplifyVector = FALSE)
  expect_equal(parsed$summary$files_reviewed, 1L)
  expect_equal(parsed$note, "Checked Methods edits.")
  expect_equal(length(parsed$actions), 3L)
})
