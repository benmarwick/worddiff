test_that("extract_bib_keys extracts entry keys and skips comment/string/preamble", {
  bib <- paste(
    "@string{j = {Journal}}",
    "@comment{ignored,}",
    "@preamble{{foo}}",
    "@article{smith2020,",
    "  author = {Smith, A.},",
    "  year = {2020}",
    "}",
    "@Book{Jones_2021:arch,",
    "  title = {Excavations}",
    "}",
    sep = "\n"
  )
  expect_equal(extract_bib_keys(bib), c("smith2020", "Jones_2021:arch"))
  expect_equal(extract_bib_keys(""), character(0))
})

test_that("yaml_bib_paths handles scalar, inline array, and block list syntax", {
  expect_equal(yaml_bib_paths(c("title: A", "bibliography: refs.bib")), "refs.bib")
  expect_equal(yaml_bib_paths("bibliography: [a.bib, 'b.bib']"), c("a.bib", "b.bib"))
  expect_equal(
    yaml_bib_paths(c("bibliography:", "  - one.bib", "  - \"two.bib\"", "format: html")),
    c("one.bib", "two.bib")
  )
})

test_that("bib_keys_for_file finds bibliography from YAML, _quarto.yml, or repo fallback", {
  skip_if_no_git()
  repo <- make_repo()
  writeLines(c("@article{marwick2020,", "  title = {Reproducible}", "}"),
             file.path(repo, "analysis", "refs.bib"))
  qmd <- c("---", "title: Paper", "bibliography: refs.bib", "---", "", "See @marwick2020.")
  writeLines(qmd, file.path(repo, "analysis", "chapter.qmd"))

  info <- bib_keys_for_file("analysis/chapter.qmd", repo, paste(qmd, collapse = "\n"))
  expect_equal(info$keys, "marwick2020")
  expect_equal(info$files, "analysis/refs.bib")

  # Non-prose files return NULL
  expect_null(bib_keys_for_file("fit.R", repo, "x <- 1"))

  # diff_refs() carries bib into payload
  w <- diff_refs(file.path(repo, "analysis", "chapter.qmd"))
  expect_equal(as.character(w$x$bib$keys), "marwick2020")
  expect_equal(as.character(w$x$bib$files), "analysis/refs.bib")

  # diff_save() embeds WorddiffRisk
  html_out <- withr::local_tempfile(fileext = ".html")
  diff_save(w, html_out)
  html <- paste(readLines(html_out, encoding = "UTF-8", warn = FALSE), collapse = "\n")
  expect_match(html, "WorddiffRisk", fixed = TRUE)
})

test_that("doc_assets_for_file finds missing images and ignores existing, URLs, YAML and code blocks", {
  skip_if_no_git()
  repo <- make_repo()
  dir.create(file.path(repo, "analysis", "figs"), recursive = TRUE)
  dir.create(file.path(repo, "shared"), recursive = TRUE)
  writeBin(as.raw(c(0x89, 0x50, 0x4e, 0x47)), file.path(repo, "analysis", "figs", "ok.png"))
  writeBin(as.raw(c(0x89, 0x50, 0x4e, 0x47)), file.path(repo, "shared", "root.png"))

  qmd <- paste(
    "---",
    "title: \"![yaml-img](yaml-missing.png)\"",
    "---",
    "",
    "![Doc relative ok](figs/ok.png){#fig-ok}",
    "![Repo relative ok](shared/root.png)",
    "![Missing local](figs/missing.png \"Caption\")",
    "![Duplicate missing](figs/missing.png)",
    "![Missing second](other.jpg)",
    "![HTTP](http://example.com/a.png)",
    "![HTTPS](https://example.com/b.png)",
    "![Data URI](data:image/png;base64,iVBORw0KGgo=)",
    "![Anchor](#fig-ok)",
    "Inline code `![inline](inline-missing.png)` is ignored.",
    "```{r}",
    "# ![in-code](code-missing.png)",
    "```",
    "~~~markdown",
    "![in-tilde](tilde-missing.png)",
    "~~~",
    sep = "\n"
  )

  res <- doc_assets_for_file("analysis/chapter.qmd", repo, qmd)
  expect_true(inherits(res$missingImages, "AsIs"))
  expect_equal(as.character(res$missingImages), c("figs/missing.png", "other.jpg"))

  # Single missing image stays JSON array via I()
  single <- doc_assets_for_file("analysis/chapter.qmd", repo, "![](only-one.png)")
  expect_true(inherits(single$missingImages, "AsIs"))
  expect_equal(
    as.character(jsonlite::toJSON(single, auto_unbox = TRUE)),
    '{"missingImages":["only-one.png"]}'
  )

  # Returns NULL when all images exist
  all_ok <- doc_assets_for_file("analysis/chapter.qmd", repo, "![](figs/ok.png)\n![](shared/root.png)")
  expect_null(all_ok)

  # Non-Quarto/Markdown files return NULL
  expect_null(doc_assets_for_file("fit.R", repo, "# ![](missing.png)"))
  expect_null(doc_assets_for_file("paper.tex", repo, "![](missing.png)"))

  # diff_refs() carries assets into payload
  writeLines(c("# Title", "", "![Broken](figs/nope.png)"),
             file.path(repo, "analysis", "chapter.qmd"))
  w <- diff_refs(file.path(repo, "analysis", "chapter.qmd"))
  expect_equal(as.character(w$x$assets$missingImages), "figs/nope.png")
})

test_that("doc_assets_for_file builds capped base64 image previews across refs", {
  skip_if_no_git()
  repo <- make_repo()

  png_v1 <- jsonlite::base64_dec(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
  )
  png_v2 <- c(png_v1, as.raw(c(0x00, 0x01, 0x02)))

  dir.create(file.path(repo, "analysis", "figs"), recursive = TRUE)
  writeBin(png_v1, file.path(repo, "analysis", "figs", "plot.png"))
  writeBin(png_v1, file.path(repo, "analysis", "figs", "old.png"))
  writeLines(
    c("# Results", "", "![Plot](figs/plot.png)", "![Old](figs/old.png)"),
    file.path(repo, "analysis", "chapter.qmd")
  )
  run_git(repo, "add", "analysis/figs/plot.png", "analysis/figs/old.png", "analysis/chapter.qmd")
  run_git(repo, "commit", "-q", "-m", "Add figures", date = "2026-04-07T10:00:00")

  # Update plot.png on disk and switch old.png -> new.png in chapter.qmd
  writeBin(png_v2, file.path(repo, "analysis", "figs", "plot.png"))
  writeBin(png_v2, file.path(repo, "analysis", "figs", "new.png"))
  writeLines(
    c("# Results", "", "![Updated plot](figs/plot.png)", "![New](figs/new.png)",
      "![Escape](../../../outside.png)"),
    file.path(repo, "analysis", "chapter.qmd")
  )

  w <- diff_refs(file.path(repo, "analysis", "chapter.qmd"))
  previews <- w$x$assets$previews
  expect_true(is.list(previews))
  expect_true("figs/plot.png" %in% names(previews))
  expect_true("figs/new.png" %in% names(previews))
  expect_true("figs/old.png" %in% names(previews))
  expect_false("../../../outside.png" %in% names(previews))

  expect_match(previews[["figs/plot.png"]]$base, "^data:image/png;base64,")
  expect_match(previews[["figs/plot.png"]]$compare, "^data:image/png;base64,")
  expect_false(identical(previews[["figs/plot.png"]]$base, previews[["figs/plot.png"]]$compare))
  expect_equal(previews[["figs/plot.png"]]$baseBytes, length(png_v1))
  expect_equal(previews[["figs/plot.png"]]$compareBytes, length(png_v2))

  expect_null(previews[["figs/new.png"]]$base)
  expect_match(previews[["figs/new.png"]]$compare, "^data:image/png;base64,")
  expect_match(previews[["figs/old.png"]]$base, "^data:image/png;base64,")

  # Size cap skips oversized images, and max_images caps total previews
  for (k in seq_len(8L)) {
    writeBin(png_v1, file.path(repo, "analysis", "figs", paste0("img", k, ".png")))
  }
  writeBin(raw(2000L), file.path(repo, "analysis", "figs", "too_big.png"))
  many_doc <- paste(
    c("![](figs/too_big.png)", paste0("![](figs/img", seq_len(8L), ".png)")),
    collapse = "\n"
  )
  capped <- doc_assets_for_file(
    "analysis/chapter.qmd", repo, many_doc,
    base_ref = "HEAD", compare_ref = "WORKTREE",
    max_bytes = 1000L, max_images = 6L
  )
  expect_false("figs/too_big.png" %in% names(capped$previews))
  expect_equal(length(capped$previews), 6L)
})
