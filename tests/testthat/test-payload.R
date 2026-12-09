test_that("detect_lang maps extensions to highlighters", {
  expect_equal(detect_lang("a/b/paper.qmd"), "quarto")
  expect_equal(detect_lang("paper.Rmd"), "quarto")
  expect_equal(detect_lang("fit.R"), "r")
  expect_equal(detect_lang("README.md"), "markdown")
  expect_equal(detect_lang("_quarto.yml"), "yaml")
  expect_equal(detect_lang("refs.bib"), "bibtex")
  expect_equal(detect_lang("thesis.tex"), "latex")
  expect_equal(detect_lang("data.csv"), "text")
  expect_equal(is_supported(c("a.qmd", "b.csv", "c.R")), c(TRUE, FALSE, TRUE))
})

test_that("diff_texts builds two- and three-way widgets", {
  w <- diff_texts(c("a", "b"), c("a", "c"), filename = "x.qmd", theme = "light")
  expect_s3_class(w, "worddiff")
  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$mode, "two")
  expect_equal(w$x$lang, "quarto")
  expect_equal(w$x$panes[[1]]$text, "a\nb")
  expect_equal(w$x$options$theme, "light")

  w3 <- diff_texts("mine", "theirs", base = "base")
  expect_equal(w3$x$mode, "three")
  expect_equal(vapply(w3$x$panes, `[[`, "", "label"), c("Mine", "Base", "Theirs"))

  added <- diff_texts(NULL, "new file")
  expect_null(added$x$panes[[1]]$text)
  expect_true("text" %in% names(added$x$panes[[1]]))
  expect_error(diff_texts(1:3, "x"), "character")
})

test_that("pane_for_ref labels refs and follows renames", {
  skip_if_no_git()
  repo <- make_repo()
  cm <- git_commits("analysis/chapter.qmd", repo)
  p <- pane_for_ref(cm$sha[2], "analysis/chapter.qmd", repo, cm)
  expect_equal(p$path, "analysis/ch.qmd")
  expect_match(p$text, "42 sites", fixed = TRUE)
  expect_equal(p$label, cm$short[2])
  expect_match(p$sublabel, "as analysis/ch.qmd", fixed = TRUE)
  expect_false(p$editable)

  wt <- pane_for_ref("WORKTREE", "analysis/chapter.qmd", repo, cm)
  expect_equal(wt$label, "Working tree")
  expect_true(wt$editable)

  cache <- new_cache()
  pane_for_ref(cm$sha[3], "analysis/chapter.qmd", repo, cm, cache = cache)
  expect_length(ls(cache), 1)
})

test_that("diff_refs defaults to the last commit against the working tree", {
  skip_if_no_git()
  repo <- make_repo()
  w <- diff_refs(file.path(repo, "analysis", "chapter.qmd"))
  cm <- git_commits("analysis/chapter.qmd", repo)
  expect_equal(w$x$panes[[1]]$ref, cm$sha[1])
  expect_equal(w$x$panes[[2]]$ref, "WORKTREE")

  run_git(repo, "branch", "coauthor")
  w3 <- diff_refs(file.path(repo, "analysis", "chapter.qmd"), compare = "HEAD", theirs = "coauthor")
  expect_equal(w3$x$mode, "three")
  expect_length(w3$x$panes, 3)
})

test_that("default_refs shows the latest change when nothing is uncommitted", {
  skip_if_no_git()
  repo <- make_repo()
  writeLines("x <- 2", file.path(repo, "fit.R"))
  run_git(repo, "commit", "-q", "-a", "-m", "Change x", date = "2026-04-01T10:00:00")
  cm <- git_commits("fit.R", repo)
  d <- default_refs(FALSE, cm, repo, "fit.R", list(active = FALSE), git_refs(repo), "main", editor = FALSE)
  expect_equal(d$base, cm$sha[2])
  expect_equal(d$compare, cm$sha[1])

  writeLines("x <- 3", file.path(repo, "fit.R"))
  d2 <- default_refs(FALSE, cm, repo, "fit.R", list(active = FALSE), git_refs(repo), "main", editor = FALSE)
  expect_equal(d2$base, cm$sha[1])
  expect_equal(d2$compare, "WORKTREE")
})

test_that("ref_choices groups refs for the dropdowns", {
  skip_if_no_git()
  repo <- make_repo()
  cm <- git_commits("analysis/chapter.qmd", repo)
  ch <- ref_choices(cm, git_refs(repo), list(active = FALSE), "analysis/chapter.qmd")
  expect_equal(names(ch)[1:2], c("Now", "This file's history"))
  expect_true("WORKTREE" %in% unlist(ch$Now))
  expect_equal(unname(unlist(ch[["This file's history"]])), cm$sha)
  merge <- list(active = TRUE, conflicted = "analysis/chapter.qmd")
  ch2 <- ref_choices(cm, git_refs(repo), merge, "analysis/chapter.qmd", has_editor = TRUE)
  expect_true(all(c("EDITOR", ":1", ":2", ":3") %in% unlist(ch2$Now)))
})

test_that("history_payload lists commits for the history strip", {
  skip_if_no_git()
  repo <- make_repo()
  cm <- git_commits("analysis/chapter.qmd", repo)
  h <- history_payload(cm, cm$sha[2], "WORKTREE")
  expect_length(h$commits, 3)
  expect_equal(h$commits[[1]]$subject, "Rename chapter")
  expect_true(h$worktree)
  expect_null(history_payload(empty_commits(), "a", "b"))
})

test_that("diff_save writes one self-contained HTML file", {
  out <- withr::local_tempfile(fileext = ".html")
  w <- diff_texts("a </script> b", "a c b", filename = "notes.md")
  diff_save(w, out)
  html <- paste(readLines(out, encoding = "UTF-8", warn = FALSE), collapse = "\n")
  expect_match(html, "Worddiff.render", fixed = TRUE)
  expect_match(html, "<\\/script> b", fixed = TRUE)
  expect_false(grepl("a </script> b", html, fixed = TRUE))
  expect_match(html, "<title>Diff of notes.md</title>", fixed = TRUE)
  expect_error(diff_save(list(), out), "worddiff widget")
})

test_that("AI commits carry badges in labels, panes and history payloads", {
  skip_if_no_git()
  repo <- make_repo()
  writeLines("x <- 2", file.path(repo, "fit.R"))
  run_git(repo, "commit", "-q", "-a",
          "-m", "Tighten fit",
          "-m", "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>",
          date = "2026-04-02T10:00:00")
  cm <- git_commits("fit.R", repo)
  labs <- commit_label(cm)
  expect_match(labs[1], "AI:Claude$", perl = TRUE)
  expect_false(grepl("AI:", labs[2], fixed = TRUE))

  p1 <- pane_for_ref(cm$sha[1], "fit.R", repo, cm)
  p2 <- pane_for_ref(cm$sha[2], "fit.R", repo, cm)
  expect_equal(p1$ai, "Claude")
  expect_null(p2$ai)

  h <- history_payload(cm, cm$sha[2], cm$sha[1])
  expect_equal(h$commits[[1]]$ai, "Claude")
  expect_null(h$commits[[2]]$ai)
})

test_that("file_choices and gadget_changed_files group changed files first", {
  skip_if_no_git()
  repo <- make_repo()
  ch0 <- gadget_changed_files(repo, has_checkpoint = FALSE)
  expect_equal(ch0$source, "head")
  expect_equal(nrow(ch0$files), 0)
  expect_equal(file_choices(c("a.R", "b.qmd"), ch0$files, ch0$source), c("a.R", "b.qmd"))

  checkpoint(repo = repo)
  writeLines("x <- 9", file.path(repo, "fit.R"))
  writeLines("new", file.path(repo, "added.md"))
  ch1 <- gadget_changed_files(repo, has_checkpoint = TRUE)
  expect_equal(ch1$source, "checkpoint")
  expect_equal(ch1$files$path, c("added.md", "fit.R"))
  fc <- file_choices(c("added.md", "analysis/chapter.qmd", "fit.R"), ch1$files, ch1$source)
  expect_equal(names(fc), c("Changed since checkpoint (2)", "Other files"))
  expect_equal(unname(unlist(fc[[1]])), c("added.md", "fit.R"))
  expect_equal(names(fc[[1]]), c("A \u00b7 added.md", "M \u00b7 fit.R"))
  expect_equal(unname(unlist(fc[[2]])), "analysis/chapter.qmd")
})

test_that("pane_for_ref encodes image files as base64 data URIs from git and WORKTREE", {
  skip_if_no_git()
  repo <- make_repo()

  expect_equal(
    is_image(c("plot.png", "Photo.JPEG", "fig.svg", "paper.qmd", "fit.R")),
    c(TRUE, TRUE, TRUE, FALSE, FALSE)
  )

  # Minimal valid 1x1 PNG bytes (contains NULs so raw_to_text treats it as binary)
  png_v1 <- jsonlite::base64_dec(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
  )
  png_v2 <- c(png_v1, as.raw(c(0x00, 0x01, 0x02, 0x03)))

  dir.create(file.path(repo, "figs"))
  writeBin(png_v1, file.path(repo, "figs", "old.png"))
  run_git(repo, "add", "figs/old.png")
  run_git(repo, "commit", "-q", "-m", "Add figure", date = "2026-04-05T10:00:00")
  run_git(repo, "mv", "figs/old.png", "figs/plot.png")
  run_git(repo, "commit", "-q", "-m", "Rename figure", date = "2026-04-06T10:00:00")
  writeBin(png_v2, file.path(repo, "figs", "plot.png"))

  cm <- git_commits("figs/plot.png", repo)

  # git_read_raw returns exact bytes; git_read still marks binary as NA
  expect_equal(git_read_raw("WORKTREE", "figs/plot.png", repo), png_v2)
  expect_equal(git_read_raw(cm$sha[1], "figs/plot.png", repo), png_v1)
  expect_null(git_read_raw("HEAD~5", "figs/plot.png", repo))
  expect_true(is.na(git_read("WORKTREE", "figs/plot.png", repo)))

  # Working tree PNG pane
  wt <- pane_for_ref("WORKTREE", "figs/plot.png", repo, cm)
  expect_null(wt$text)
  expect_equal(wt$bytes, length(png_v2))
  expect_match(wt$image, "^data:image/png;base64,[A-Za-z0-9+/=]+$")
  expect_equal(
    jsonlite::base64_dec(sub("^data:image/png;base64,", "", wt$image)),
    png_v2
  )
  expect_false(grepl("binary file", wt$sublabel, fixed = TRUE))

  # Commit PNG pane + rename follow + cache
  cache <- new_cache()
  old_pane <- pane_for_ref(cm$sha[2], "figs/plot.png", repo, cm, cache = cache)
  expect_null(old_pane$text)
  expect_equal(old_pane$path, "figs/old.png")
  expect_equal(old_pane$bytes, length(png_v1))
  expect_equal(
    jsonlite::base64_dec(sub("^data:image/png;base64,", "", old_pane$image)),
    png_v1
  )
  expect_match(old_pane$sublabel, "as figs/old.png", fixed = TRUE)
  expect_false(grepl("binary file", old_pane$sublabel, fixed = TRUE))
  expect_length(ls(cache), 1)
  old_pane_cached <- pane_for_ref(cm$sha[2], "figs/plot.png", repo, cm, cache = cache)
  expect_equal(old_pane_cached$image, old_pane$image)

  # Absent image at older commit before it existed
  first_sha <- git_commits("fit.R", repo)$sha[1]
  absent <- pane_for_ref(first_sha, "figs/plot.png", repo, cm)
  expect_null(absent$text)
  expect_null(absent$image)
  expect_false(grepl("binary file", absent$sublabel, fixed = TRUE))

  # Oversized image (> 4 MB) gets sublabel note instead of data URI
  big_path <- file.path(repo, "figs", "huge.png")
  writeBin(raw(4000001L), big_path)
  big_pane <- pane_for_ref("WORKTREE", "figs/huge.png", repo)
  expect_null(big_pane$text)
  expect_null(big_pane$image)
  expect_equal(big_pane$bytes, 4000001L)
  expect_match(big_pane$sublabel, "image too large to preview", fixed = TRUE)

  # SVG uses image/svg+xml MIME type
  writeLines("<svg xmlns=\"http://www.w3.org/2000/svg\"/>", file.path(repo, "figs", "icon.svg"))
  svg_pane <- pane_for_ref("WORKTREE", "figs/icon.svg", repo)
  expect_match(svg_pane$image, "^data:image/svg\\+xml;base64,")
})

test_that("docx files map to markdown and fall back gracefully without pandoc", {
  expect_equal(detect_lang("manuscript.docx"), "markdown")
  expect_true(is_supported("manuscript.docx"))
  expect_equal(is_docx(c("paper.docx", "Paper.DOCX", "paper.qmd")), c(TRUE, TRUE, FALSE))

  # Missing pandoc returns NA with a clear install note
  no_pandoc <- docx_raw_to_markdown(as.raw(c(0x50, 0x4b, 0x03, 0x04)), pandoc_exe = "")
  expect_true(is.na(no_pandoc))
  expect_match(attr(no_pandoc, "note"), "install pandoc", ignore.case = TRUE)
  expect_null(docx_raw_to_markdown(NULL, pandoc_exe = ""))
  expect_equal(docx_raw_to_markdown(raw(0), pandoc_exe = ""), "")
})

test_that("pane_for_ref and diff_refs convert .docx versions via pandoc when available", {
  skip_if_no_git()
  pandoc <- find_pandoc_exe()
  skip_if(!nzchar(pandoc), "pandoc not installed")

  repo <- make_repo()
  make_docx <- function(md_lines, out_path) {
    md_tmp <- tempfile("worddiff-test-", fileext = ".md")
    on.exit(unlink(md_tmp), add = TRUE)
    writeLines(md_lines, md_tmp)
    status <- system2(pandoc, c("-f", "markdown", "-t", "docx", shQuote(md_tmp), "-o", shQuote(out_path)))
    expect_equal(as.integer(status), 0L)
  }

  docx_path <- file.path(repo, "manuscript.docx")
  make_docx(c("# Introduction", "", "We sampled 40 sites in 2019."), docx_path)
  run_git(repo, "add", "manuscript.docx")
  run_git(repo, "commit", "-q", "-m", "Add Word draft", date = "2026-04-08T10:00:00")

  make_docx(c("# Introduction", "", "We sampled 45 sites in 2020."), docx_path)

  cm <- git_commits("manuscript.docx", repo)
  cache <- new_cache()
  p_old <- pane_for_ref(cm$sha[1], "manuscript.docx", repo, cm, cache = cache)
  p_new <- pane_for_ref("WORKTREE", "manuscript.docx", repo, cm, cache = cache)

  expect_match(p_old$text, "40 sites", fixed = TRUE)
  expect_match(p_new$text, "45 sites", fixed = TRUE)
  expect_match(p_old$sublabel, "converted via pandoc", fixed = TRUE)
  expect_match(p_new$sublabel, "converted via pandoc", fixed = TRUE)
  expect_false(p_old$editable)
  expect_false(p_new$editable)
  expect_length(ls(cache), 1L)

  # Cached lookup returns the same converted markdown
  p_old_cached <- pane_for_ref(cm$sha[1], "manuscript.docx", repo, cm, cache = cache)
  expect_equal(p_old_cached$text, p_old$text)

  # diff_refs produces a markdown widget ready to render
  w <- diff_refs(docx_path)
  expect_s3_class(w, "worddiff")
  expect_equal(w$x$lang, "markdown")
  expect_match(w$x$panes[[1]]$text, "40 sites", fixed = TRUE)
  expect_match(w$x$panes[[2]]$text, "45 sites", fixed = TRUE)

  # default_refs detects uncommitted binary change on disk (does not compare NA == NA)
  run_git(repo, "commit", "-q", "-a", "-m", "Second Word draft", date = "2026-04-09T10:00:00")
  cm2 <- git_commits("manuscript.docx", repo)
  d_clean <- default_refs(FALSE, cm2, repo, "manuscript.docx", list(active = FALSE), git_refs(repo), "main", editor = FALSE)
  expect_equal(d_clean$base, cm2$sha[2])
  expect_equal(d_clean$compare, cm2$sha[1])

  make_docx(c("# Introduction", "", "We sampled 50 sites in 2021."), docx_path)
  d_dirty <- default_refs(FALSE, cm2, repo, "manuscript.docx", list(active = FALSE), git_refs(repo), "main", editor = FALSE)
  expect_equal(d_dirty$base, cm2$sha[1])
  expect_equal(d_dirty$compare, "WORKTREE")

  # Corrupted bytes fall back gracefully with a note
  bad <- docx_raw_to_markdown(charToRaw("not a valid zip or docx"), pandoc_exe = pandoc)
  expect_true(is.na(bad))
  expect_match(attr(bad, "note"), "pandoc", ignore.case = TRUE)
})
