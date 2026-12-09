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
