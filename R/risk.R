# Bibliography discovery and BibTeX key extraction for citation risk checks.

BIB_DOC_EXT <- c("qmd", "rmd", "md", "markdown", "tex")

# Extract unique BibTeX entry keys from raw BibTeX text.
extract_bib_keys <- function(text) {
  if (is.null(text) || !length(text) || is.na(text) || !nzchar(text)) return(character(0))
  m <- gregexpr("@([A-Za-z]+)\\s*\\{\\s*([^,\\s\\}]+)\\s*,", text, perl = TRUE)
  hits <- regmatches(text, m)[[1]]
  if (!length(hits)) return(character(0))
  types <- tolower(sub("^@([A-Za-z]+)\\s*\\{.*$", "\\1", hits, perl = TRUE))
  keys <- sub("^@[A-Za-z]+\\s*\\{\\s*([^,\\s\\}]+)\\s*,$", "\\1", hits, perl = TRUE)
  keep <- !(types %in% c("comment", "preamble", "string"))
  unique(keys[keep])
}

strip_yaml_quotes <- function(x) {
  x <- trimws(x)
  sub("^(['\"])(.*)\\1$", "\\2", x, perl = TRUE)
}

# Extract bibliography file paths from YAML lines (front matter or _quarto.yml).
yaml_bib_paths <- function(lines) {
  if (!length(lines)) return(character(0))
  out <- character(0)
  n <- length(lines)
  i <- 1L
  while (i <= n) {
    m <- regexec("^(\\s*)bibliography\\s*:\\s*(.*)$", lines[i], perl = TRUE)
    g <- regmatches(lines[i], m)[[1]]
    if (length(g) == 3L) {
      indent <- nchar(g[2])
      val <- trimws(sub("\\s+#.*$", "", g[3], perl = TRUE))
      if (nzchar(val)) {
        if (startsWith(val, "[") && endsWith(val, "]")) {
          inner <- substr(val, 2L, nchar(val) - 1L)
          parts <- strsplit(inner, ",", fixed = TRUE)[[1]]
          out <- c(out, vapply(parts, strip_yaml_quotes, "", USE.NAMES = FALSE))
        } else {
          out <- c(out, strip_yaml_quotes(val))
        }
      } else {
        j <- i + 1L
        while (j <= n) {
          if (!nzchar(trimws(lines[j])) || grepl("^\\s*#", lines[j])) { j <- j + 1L; next }
          bm <- regexec("^(\\s*)-\\s+(.*)$", lines[j], perl = TRUE)
          bg <- regmatches(lines[j], bm)[[1]]
          if (length(bg) == 3L && nchar(bg[2]) >= indent) {
            item <- trimws(sub("\\s+#.*$", "", bg[3], perl = TRUE))
            out <- c(out, strip_yaml_quotes(item))
            j <- j + 1L
          } else {
            break
          }
        }
        i <- j - 1L
      }
    }
    i <- i + 1L
  }
  unique(out[nzchar(out)])
}

doc_bib_paths <- function(text, ext) {
  if (is.null(text) || !length(text) || is.na(text) || !nzchar(text)) return(character(0))
  lines <- split_lines_exact(text)
  if (!length(lines)) return(character(0))
  if (ext == "tex") {
    out <- character(0)
    m1 <- gregexpr("\\\\(?:addbibresource|bibliography)\\s*(?:\\[[^\\]]*\\])?\\{([^}]+)\\}", text, perl = TRUE)
    for (h in regmatches(text, m1)[[1]]) {
      inner <- sub("^.*\\{([^}]+)\\}$", "\\1", h, perl = TRUE)
      parts <- trimws(strsplit(inner, ",", fixed = TRUE)[[1]])
      for (p in parts[nzchar(parts)]) {
        if (!grepl("\\.bib$", p, ignore.case = TRUE)) p <- paste0(p, ".bib")
        out <- c(out, p)
      }
    }
    return(unique(out))
  }
  # YAML front matter delimited by ---
  if (!grepl("^---\\s*$", lines[1])) return(character(0))
  end <- which(grepl("^(---|\\.\\.\\.)\\s*$", lines[-1]))
  if (!length(end)) return(character(0))
  yaml_bib_paths(lines[seq.int(2L, end[1])])
}

resolve_bib_file <- function(bib_rel, doc_dir, repo) {
  cands <- unique(c(
    file.path(doc_dir, bib_rel),
    file.path(repo, bib_rel)
  ))
  for (p in cands) {
    if (file.exists(p) && !dir.exists(p)) return(normalizePath(p, winslash = "/", mustWork = TRUE))
  }
  NULL
}

# Collect BibTeX keys for a document in `repo`. Returns NULL when the file is
# not a prose document or no .bib files are present.
bib_keys_for_file <- function(file, repo, text = NULL) {
  ext <- tolower(file_ext(file %||% ""))
  if (!(ext %in% BIB_DOC_EXT)) return(NULL)
  repo_norm <- normalizePath(repo, winslash = "/", mustWork = TRUE)
  doc_dir <- dirname(file.path(repo_norm, file))

  declared <- doc_bib_paths(text, ext)
  for (qy in c("_quarto.yml", "_quarto.yaml")) {
    qp <- file.path(repo_norm, qy)
    if (file.exists(qp)) {
      qtxt <- raw_to_text(read_raw_retry(qp, file.size(qp)))
      if (!is.null(qtxt) && !is.na(qtxt)) declared <- unique(c(declared, yaml_bib_paths(split_lines_exact(qtxt))))
    }
  }

  fulls <- character(0)
  for (b in declared) {
    r <- resolve_bib_file(b, doc_dir, repo_norm)
    if (!is.null(r)) fulls <- c(fulls, r)
  }

  # Fallback: any .bib files tracked/untracked in the repo
  if (!length(fulls)) {
    all_f <- git_files(repo_norm)
    bibs <- all_f[grepl("\\.bib$", all_f, ignore.case = TRUE)]
    if (length(bibs) > 20L) bibs <- bibs[seq_len(20L)]
    for (b in bibs) {
      p <- file.path(repo_norm, b)
      if (file.exists(p) && !dir.exists(p)) fulls <- c(fulls, normalizePath(p, winslash = "/", mustWork = TRUE))
    }
  }
  fulls <- unique(fulls)
  if (!length(fulls)) return(NULL)

  keys <- character(0)
  rel_files <- character(0)
  for (p in fulls) {
    sz <- file.size(p)
    if (is.na(sz) || sz <= 0 || sz > 5e6) next
    txt <- raw_to_text(read_raw_retry(p, sz))
    if (is.null(txt) || is.na(txt)) next
    keys <- c(keys, extract_bib_keys(txt))
    rel_files <- c(rel_files, rel_path(p, repo_norm))
  }
  if (!length(rel_files)) return(NULL)
  list(keys = sort(unique(keys)), files = rel_files)
}
