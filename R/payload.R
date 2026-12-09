# Building what the browser receives.

SPECIAL_REFS <- c("WORKTREE", "INDEX", "EDITOR", "CHECKPOINT", ":1", ":2", ":3")

file_ext <- function(path) {
  m <- regmatches(path, regexpr("\\.([A-Za-z0-9]+)$", path))
  if (length(m)) substring(m, 2) else ""
}

#' Language used for syntax colouring, from a file name
#' @noRd
detect_lang <- function(path) {
  base <- basename(path %||% "")
  if (grepl("^_quarto\\.ya?ml$", base)) return("yaml")
  if (identical(base, ".Rprofile")) return("r")
  switch(tolower(file_ext(base)),
         r = "r", qmd = "quarto", rmd = "quarto",
         md = , markdown = "markdown",
         yml = , yaml = "yaml",
         bib = "bibtex", tex = "latex",
         docx = "markdown",
         py = "python", sh = "bash", sql = "sql", js = "js",
         "text")
}

SUPPORTED_EXT <- c("r", "qmd", "rmd", "md", "markdown", "yml", "yaml", "bib", "tex", "docx")

is_supported <- function(paths) {
  tolower(vapply(paths, file_ext, "")) %in% SUPPORTED_EXT
}

IMAGE_EXT <- c("png", "jpg", "jpeg", "gif", "webp", "svg")
IMAGE_MIME <- c(
  png = "image/png",
  jpg = "image/jpeg",
  jpeg = "image/jpeg",
  gif = "image/gif",
  webp = "image/webp",
  svg = "image/svg+xml"
)

is_image <- function(paths) {
  if (!length(paths)) return(logical(0))
  tolower(vapply(paths, file_ext, "")) %in% IMAGE_EXT
}

is_docx <- function(paths) {
  if (!length(paths)) return(logical(0))
  tolower(vapply(paths, file_ext, "", USE.NAMES = FALSE)) == "docx"
}

encode_image_data_uri <- function(bytes, path, max_bytes = 4e6, fallback_path = NULL) {
  if (is.null(bytes) || !length(bytes)) return(NULL)
  nbytes <- length(bytes)
  if (nbytes > max_bytes) {
    return(list(uri = NULL, bytes = nbytes, too_large = TRUE))
  }
  ext <- tolower(file_ext(path))
  mime <- unname(IMAGE_MIME[ext])
  if (is.na(mime) && !is.null(fallback_path)) {
    mime <- unname(IMAGE_MIME[tolower(file_ext(fallback_path))])
  }
  if (is.na(mime)) return(NULL)
  b64 <- gsub("[\r\n]", "", jsonlite::base64_enc(bytes))
  list(uri = paste0("data:", mime, ";base64,", b64), bytes = nbytes, too_large = FALSE)
}

find_pandoc_exe <- function() {
  exe <- unname(Sys.which("pandoc"))
  if (nzchar(exe)) return(exe)
  if (requireNamespace("rmarkdown", quietly = TRUE)) {
    fp <- tryCatch(rmarkdown::find_pandoc(), error = function(e) NULL)
    if (!is.null(fp) && !is.null(fp$dir) && nzchar(fp$dir)) {
      cands <- if (.Platform$OS.type == "windows") c("pandoc.exe", "pandoc") else "pandoc"
      for (nm in cands) {
        p <- file.path(fp$dir, nm)
        if (file.exists(p)) return(p)
      }
    }
  }
  env_dir <- Sys.getenv("RSTUDIO_PANDOC", unset = "")
  if (nzchar(env_dir)) {
    cands <- if (.Platform$OS.type == "windows") c("pandoc.exe", "pandoc") else "pandoc"
    for (nm in cands) {
      p <- file.path(env_dir, nm)
      if (file.exists(p)) return(p)
    }
  }
  ""
}

docx_raw_to_markdown <- function(bytes, pandoc_exe = find_pandoc_exe()) {
  if (is.null(bytes)) return(NULL)
  if (!length(bytes)) return("")
  if (is.null(pandoc_exe) || !nzchar(pandoc_exe)) {
    return(structure(NA_character_, reason = "docx",
                     note = "install pandoc to diff .docx files"))
  }
  in_file <- tempfile("worddiff-docx-", fileext = ".docx")
  out_file <- tempfile("worddiff-docx-", fileext = ".md")
  err_file <- tempfile("worddiff-docx-", fileext = ".err")
  on.exit(unlink(c(in_file, out_file, err_file)), add = TRUE)
  writeBin(bytes, in_file)
  status <- suppressWarnings(
    system2(
      pandoc_exe,
      c("-f", "docx", "-t", "markdown", "--wrap=none",
        shQuote(in_file), "-o", shQuote(out_file)),
      stdout = FALSE, stderr = err_file
    )
  )
  if (!identical(as.integer(status), 0L) || !file.exists(out_file)) {
    return(structure(NA_character_, reason = "docx",
                     note = "pandoc could not convert this .docx file"))
  }
  sz <- file.size(out_file)
  txt <- if (is.na(sz) || sz == 0) "" else raw_to_text(read_raw_retry(out_file, sz))
  if (is.null(txt) || (length(txt) == 1L && is.na(txt))) {
    return(structure(NA_character_, reason = "docx",
                     note = "pandoc could not convert this .docx file"))
  }
  attr(txt, "note") <- "converted via pandoc"
  txt
}

as_text <- function(x) {
  if (is.null(x)) return(NULL)
  if (!is.character(x)) stop("Text must be a character vector or NULL.", call. = FALSE)
  if (length(x) == 1 && is.na(x)) return(x)
  paste(enc2utf8(x), collapse = "\n")
}

fmt_day <- function(time) {
  if (is.null(time) || !length(time) || is.na(time)) return("")
  t <- as.POSIXct(time, origin = "1970-01-01")
  this_year <- format(Sys.Date(), "%Y")
  out <- if (identical(format(t, "%Y"), this_year)) format(t, "%d %b") else format(t, "%d %b %Y")
  sub("^0", "", out)
}

commit_label <- function(cm) {
  if (!nrow(cm)) return(character(0))
  base <- paste(cm$short, vapply(cm$time, fmt_day, ""), cm$subject, cm$author, sep = " \u00b7 ")
  ai <- if ("ai" %in% names(cm)) cm$ai else rep("", nrow(cm))
  ifelse(nzchar(ai), paste0(base, " \u00b7 AI:", ai), base)
}

# Path the file had at a ref (renames are followed through the history).
path_at_ref <- function(ref, file, commits) {
  if (!is.null(commits) && nrow(commits)) {
    i <- match(ref, commits$sha)
    if (!is.na(i)) return(commits$path[i])
  }
  file
}

ref_label <- function(ref, path, file, commits, repo) {
  special <- switch(ref,
    WORKTREE = list(label = "Working tree", sublabel = "on disk"),
    INDEX = list(label = "Staged", sublabel = "git index"),
    EDITOR = list(label = "Editor", sublabel = "unsaved changes"),
    ":1" = list(label = "Merge base", sublabel = "stage 1"),
    ":2" = list(label = "Ours", sublabel = "stage 2, HEAD"),
    ":3" = list(label = "Theirs", sublabel = "stage 3, MERGE_HEAD"),
    CHECKPOINT = {
      d <- git_describe(CHECKPOINT_REF, repo)
      list(label = "Checkpoint",
           sublabel = if (is.null(d)) "none set; run checkpoint()" else
             paste(c(format(as.POSIXct(d$time, origin = "1970-01-01"), "%d %b %H:%M"),
                     if (!identical(d$subject, "worddiff checkpoint")) d$subject), collapse = " \u00b7 "))
    },
    NULL)
  if (!is.null(special)) return(special)
  i <- if (!is.null(commits) && nrow(commits)) match(ref, commits$sha) else NA
  if (!is.na(i)) {
    sub <- paste(fmt_day(commits$time[i]), commits$subject[i], commits$author[i], sep = " \u00b7 ")
    if (!identical(path, file)) sub <- paste0(sub, " \u00b7 as ", path)
    ai <- if ("ai" %in% names(commits) && nzchar(commits$ai[i])) commits$ai[i] else NULL
    return(list(label = commits$short[i], sublabel = sub, ai = ai))
  }
  d <- git_describe(ref, repo)
  if (is.null(d)) return(list(label = ref, sublabel = "not found"))
  is_sha <- grepl("^[0-9a-f]{7,40}$", ref)
  list(label = if (is_sha) d$short else ref,
       sublabel = paste(c(if (!is_sha) d$short, fmt_day(d$time), d$subject), collapse = " \u00b7 "),
       ai = if (!is.null(d$ai) && nzchar(d$ai)) d$ai else NULL)
}

new_cache <- function() new.env(parent = emptyenv())

# One pane: text (or image data URI), labels and flags for a ref.
pane_for_ref <- function(ref, file, repo, commits = NULL, editor_text = NULL, cache = NULL) {
  path <- path_at_ref(ref, file, commits)
  key <- paste(ref, path, sep = "\r")
  cacheable <- !is.null(cache) && grepl("^[0-9a-f]{40}$", ref)
  if (is_image(path) && !identical(ref, "EDITOR")) {
    bytes <- NULL
    if (cacheable && exists(key, envir = cache, inherits = FALSE)) {
      cached <- get(key, envir = cache)
      bytes <- cached$bytes
      path <- cached$path
    } else {
      bytes <- git_read_raw(ref, path, repo)
      if (is.null(bytes) && !is.null(commits) && nrow(commits) && !(ref %in% SPECIAL_REFS)) {
        for (p in setdiff(unique(commits$path), path)) {          # file renamed since
          bytes <- git_read_raw(ref, p, repo)
          if (!is.null(bytes)) { path <- p; break }
        }
      }
      if (cacheable) assign(key, list(bytes = bytes, path = path), envir = cache)
    }
    lab <- ref_label(ref, path, file, commits, repo)
    note <- NULL
    data_uri <- NULL
    nbytes <- NULL
    enc <- encode_image_data_uri(bytes, path, max_bytes = 4e6, fallback_path = file)
    if (!is.null(enc)) {
      nbytes <- enc$bytes
      if (isTRUE(enc$too_large)) {
        note <- "image too large to preview"
      } else {
        data_uri <- enc$uri
      }
    }
    if (!is.null(note)) lab$sublabel <- paste(c(lab$sublabel, note), collapse = " \u00b7 ")
    out <- list(text = NULL,
                label = lab$label, sublabel = lab$sublabel, ref = ref, path = path,
                editable = ref %in% c("WORKTREE", "EDITOR"))
    if (!is.null(data_uri)) out$image <- data_uri
    if (!is.null(nbytes)) out$bytes <- nbytes
    if (!is.null(lab$ai) && nzchar(lab$ai)) out$ai <- lab$ai
    return(out)
  }
  if (is_docx(path) && !identical(ref, "EDITOR")) {
    text <- NULL
    if (cacheable && exists(key, envir = cache, inherits = FALSE)) {
      cached <- get(key, envir = cache)
      text <- cached$text
      path <- cached$path
    } else {
      bytes <- git_read_raw(ref, path, repo)
      if (is.null(bytes) && !is.null(commits) && nrow(commits) && !(ref %in% SPECIAL_REFS)) {
        for (p in setdiff(unique(commits$path), path)) {          # file renamed since
          bytes <- git_read_raw(ref, p, repo)
          if (!is.null(bytes)) { path <- p; break }
        }
      }
      text <- docx_raw_to_markdown(bytes)
      if (cacheable) assign(key, list(text = text, path = path), envir = cache)
    }
    lab <- ref_label(ref, path, file, commits, repo)
    note <- attr(text, "note") %||% (if (length(text) == 1 && is.na(text)) {
      "install pandoc to diff .docx files"
    })
    if (length(text) == 1 && is.na(text)) text <- NULL
    if (!is.null(note)) lab$sublabel <- paste(c(lab$sublabel, note), collapse = " \u00b7 ")
    out <- list(text = if (is.null(text)) NULL else as.character(text),
                label = lab$label, sublabel = lab$sublabel, ref = ref, path = path,
                editable = FALSE)
    if (!is.null(lab$ai) && nzchar(lab$ai)) out$ai <- lab$ai
    return(out)
  }
  text <- NULL
  if (cacheable && exists(key, envir = cache, inherits = FALSE)) {
    text <- get(key, envir = cache)
  } else {
    text <- if (identical(ref, "EDITOR")) editor_text else git_read(ref, path, repo)
    if (is.null(text) && !is.null(commits) && nrow(commits) && !(ref %in% SPECIAL_REFS)) {
      for (p in setdiff(unique(commits$path), path)) {          # file renamed since
        text <- git_read(ref, p, repo)
        if (!is.null(text)) { path <- p; break }
      }
    }
    if (cacheable) assign(key, text, envir = cache)
  }
  lab <- ref_label(ref, path, file, commits, repo)
  note <- attr(text, "note") %||% (if (length(text) == 1 && is.na(text)) {
    paste0(attr(text, "reason") %||% "binary", " file, not shown")
  })
  if (length(text) == 1 && is.na(text)) text <- NULL
  if (!is.null(note)) lab$sublabel <- paste(c(lab$sublabel, note), collapse = " \u00b7 ")
  out <- list(text = if (is.null(text)) NULL else as.character(text),
              label = lab$label, sublabel = lab$sublabel, ref = ref, path = path,
              editable = ref %in% c("WORKTREE", "EDITOR"))
  if (!is.null(lab$ai) && nzchar(lab$ai)) out$ai <- lab$ai
  out
}

history_payload <- function(commits, base, compare) {
  if (is.null(commits) || !nrow(commits)) return(NULL)
  ai_col <- if ("ai" %in% names(commits)) commits$ai else rep("", nrow(commits))
  rows <- lapply(seq_len(nrow(commits)), function(i) {
    row <- list(ref = commits$sha[i], short = commits$short[i], date = fmt_day(commits$time[i]),
                subject = commits$subject[i], author = commits$author[i], lines = commits$lines[i])
    if (nzchar(ai_col[i])) row$ai <- ai_col[i]
    row
  })
  list(commits = rows, base = base, compare = compare, worktree = TRUE)
}

make_payload <- function(mode, panes, filename, lang = NULL, history = NULL, view = NULL,
                         wrap = NULL, ignore_whitespace = FALSE, theme = NULL,
                         toolbar = TRUE, meaning = TRUE, model = NULL, bib = NULL,
                         assets = NULL) {
  x <- list(
    mode = mode,
    filename = filename,
    lang = lang %||% detect_lang(filename),
    panes = panes,
    history = history,
    options = list(view = view, wrap = wrap, ignoreWhitespace = isTRUE(ignore_whitespace),
                   theme = theme %||% default_theme(), toolbar = toolbar,
                   meaning = !isFALSE(meaning))
  )
  x$meaning <- model
  if (!is.null(bib)) {
    x$bib <- list(keys = I(as.character(bib$keys)), files = I(as.character(bib$files)))
  }
  if (!is.null(assets)) {
    x$assets <- assets
  }
  x
}
