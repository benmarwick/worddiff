# Screenshots of the full viewer (dropdown bar and diff) for the vignette and
# articles, made by driving the gadget headlessly with shinytest2.
#
# Run from the package root before a release:
#   Rscript tools/screenshots.R
# Needs: shinytest2, pkgload, bash and git. Not part of the built package.

stopifnot(requireNamespace("shinytest2"), requireNamespace("pkgload"))
pkgload::load_all(".", quiet = TRUE)

repo <- file.path(tempdir(), "wd-demo")
status <- system2("bash", c("tools/demo/make-demo-repo.sh", shQuote(repo)))
stopifnot(identical(as.integer(status), 0L))

file <- "analysis/ch2-survey.qmd"
files <- git_files(repo)

shoot <- function(out, theme = "light", three_way = FALSE, width = 1280, height = 720) {
  app <- shiny::shinyApp(
    ui = gadget_ui(files[is_supported(files)], file, dark = theme == "dark", three_way = three_way),
    server = gadget_server(repo, theme,
                           start = list(file = file, base = NULL, compare = NULL, theirs = NULL))
  )
  drv <- shinytest2::AppDriver$new(app, width = width, height = height,
                                   name = basename(out), variant = NULL)
  on.exit(drv$stop(), add = TRUE)
  drv$wait_for_idle(duration = 1000)
  drv$get_screenshot(out)
  message("Wrote ", out)
}

shoot("vignettes/figures/viewer.png")
dir.create("vignettes/articles/figures", recursive = TRUE, showWarnings = FALSE)
shoot("vignettes/articles/figures/viewer-dark.png", theme = "dark")
shoot("vignettes/articles/figures/three-way.png", three_way = TRUE)

# Compress: pngquant cuts these screenshots to about a quarter of their size.
if (nzchar(Sys.which("pngquant"))) {
  pngs <- c("vignettes/figures/viewer.png",
            list.files("vignettes/articles/figures", "\\.png$", full.names = TRUE))
  for (p in pngs) system2("pngquant", c("--force", "--skip-if-larger", "--ext", ".png", "96", shQuote(p)))
} else {
  message("Install pngquant to compress the screenshots before committing them.")
}
