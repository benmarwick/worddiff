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
