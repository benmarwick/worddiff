#' Meaning checks and the optional meaning model
#'
#' The viewer flags changed sentences whose meaning may have moved: a
#' negation added or dropped, an opposite word, a reversed comparison sign,
#' a hedge removed or added, an association turned into a cause, a wider or
#' narrower quantifier, or a changed number. These rules always run, need
#' nothing installed, and also work in saved HTML files and knitted
#' documents. Press `m` and `M` in the viewer to step through the checks.
#'
#' An optional small entailment model, nli-deberta-v3-xsmall, can read each
#' changed pair of sentences in both directions and catch rewordings the
#' rules miss. It runs inside the [word_diff()] viewer, on your computer,
#' with Transformers.js; your text is never sent anywhere. The model is not
#' part of the package: `meaning_model_download()` fetches it once (about
#' 120 MB, from Hugging Face and jsDelivr) into `meaning_model_dir()`.
#' Nothing is downloaded unless you call it or press *Download* in the
#' viewer's meaning panel.
#'
#' Both stages give hints to check, not verdicts. The rules see exact words
#' only. The model recognises strict logical implication, so it is often
#' unsure, and it reads English only.
#'
#' To fetch the files from a mirror, set
#' `options(worddiff.meaning_cdn = , worddiff.meaning_hub = )` to the base
#' URLs that stand in for jsDelivr's Transformers.js folder and the model's
#' Hugging Face folder.
#'
#' @param force Download again even if the files are already present.
#' @param quiet Suppress progress messages.
#' @return `meaning_model_download()` returns the model folder, invisibly.
#'   `meaning_model_status()` returns a list with `ready` (`TRUE` when every
#'   required file is present), `dir`, `files` (a data frame of files,
#'   whether each is present and its size in bytes) and `size` (total bytes).
#'   `meaning_model_dir()` returns the folder path. `meaning_model_remove()`
#'   returns `TRUE`, invisibly, if the folder is gone.
#' @section Licences:
#' The model (Xenova/nli-deberta-v3-xsmall, an ONNX
#'   conversion of cross-encoder/nli-deberta-v3-xsmall) and Transformers.js
#'   are licensed under Apache-2.0; ONNX Runtime Web is licensed under MIT.
#'   They are downloaded to your computer, not distributed with worddiff.
#' @examples
#' meaning_model_status()$ready
#' \dontrun{
#' meaning_model_download()
#' word_diff("paper.qmd")
#' }
#' @name meaning-model
NULL

MEANING_TRANSFORMERS <- "3.8.1"
MEANING_MODEL <- "nli-deberta-v3-xsmall"

meaning_files <- function() {
  cdn <- getOption("worddiff.meaning_cdn",
                   paste0("https://cdn.jsdelivr.net/npm/@huggingface/transformers@", MEANING_TRANSFORMERS, "/dist/"))
  hub <- getOption("worddiff.meaning_hub",
                   paste0("https://huggingface.co/Xenova/", MEANING_MODEL, "/resolve/main/"))
  cdn <- sub("/?$", "/", cdn)
  hub <- sub("/?$", "/", hub)
  lib <- c("transformers.min.js", "ort-wasm-simd-threaded.jsep.wasm", "ort-wasm-simd-threaded.jsep.mjs")
  mod <- c("config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json",
           "added_tokens.json", "onnx/model_quantized.onnx")
  # The runtime's .mjs loader is saved as .js: browsers only load modules
  # served as JavaScript, and a local server may not know .mjs.
  data.frame(
    path = c(paste0("lib/", sub("\\.mjs$", ".js", lib)), paste0("models/", MEANING_MODEL, "/", mod)),
    url = c(paste0(cdn, lib), paste0(hub, mod)),
    required = c(TRUE, TRUE, FALSE, TRUE, TRUE, TRUE, FALSE, FALSE, TRUE),
    stringsAsFactors = FALSE
  )
}

#' @rdname meaning-model
#' @export
meaning_model_dir <- function() {
  file.path(tools::R_user_dir("worddiff", "cache"), "meaning",
            paste0(MEANING_MODEL, "-tfjs-", MEANING_TRANSFORMERS))
}

#' @rdname meaning-model
#' @export
meaning_model_status <- function() {
  dir <- meaning_model_dir()
  f <- meaning_files()
  full <- file.path(dir, f$path)
  size <- ifelse(file.exists(full), file.size(full), NA_real_)
  present <- !is.na(size) & size > 0
  list(ready = all(present[f$required]), dir = dir,
       files = data.frame(path = f$path, required = f$required, present = present, size = size,
                          stringsAsFactors = FALSE),
       size = sum(size, na.rm = TRUE))
}

#' @rdname meaning-model
#' @export
meaning_model_download <- function(force = FALSE, quiet = FALSE) {
  dir <- meaning_model_dir()
  f <- meaning_files()
  say <- function(...) if (!quiet) message(...)
  old <- options(timeout = max(900, getOption("timeout", 60)))
  on.exit(options(old), add = TRUE)
  say("Downloading the meaning model to ", dir)
  for (i in seq_len(nrow(f))) {
    dest <- file.path(dir, f$path[i])
    if (!force && file.exists(dest) && file.size(dest) > 0) next
    dir.create(dirname(dest), recursive = TRUE, showWarnings = FALSE)
    part <- paste0(dest, ".part")
    ok <- tryCatch({
      utils::download.file(f$url[i], part, mode = "wb", quiet = TRUE)
      file.exists(part) && file.size(part) > 0
    }, error = function(e) FALSE, warning = function(w) FALSE)
    if (!ok) {
      unlink(part)
      if (f$required[i]) stop("Could not download ", f$url[i], call. = FALSE)
      next
    }
    if (file.exists(dest)) unlink(dest)          # file.rename() will not replace a file on Windows
    file.rename(part, dest)
    say(sprintf("  %-45s %6.1f MB", f$path[i], file.size(dest) / 1e6))
  }
  st <- meaning_model_status()
  if (!st$ready) stop("The meaning model is incomplete in ", dir, call. = FALSE)
  say(sprintf("Done: %.0f MB.", st$size / 1e6))
  invisible(dir)
}

#' @rdname meaning-model
#' @export
meaning_model_remove <- function() {
  dir <- meaning_model_dir()
  unlink(dir, recursive = TRUE)
  invisible(!dir.exists(dir))
}

# What the viewer needs to know about the model.
meaning_payload <- function() {
  list(status = if (meaning_model_status()$ready) "ready" else "absent",
       base = "worddiff-meaning/", size = "about 120 MB", model = MEANING_MODEL)
}

# Serve the model folder to the viewer. The folder is created so that the
# path exists before a download, which fills it later.
meaning_serve <- function() {
  dir <- meaning_model_dir()
  dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  shiny::addResourcePath("worddiff-meaning", dir)
  invisible(dir)
}
