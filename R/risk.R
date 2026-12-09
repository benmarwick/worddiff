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

DOC_ASSET_EXT <- c("qmd", "rmd", "md", "markdown")

# Extract unique Markdown image paths from a Quarto/Markdown document,
# skipping YAML front matter, fenced code blocks, and inline code spans.
extract_doc_image_refs <- function(text) {
  if (is.null(text) || !length(text)) return(character(0))
  if (length(text) > 1L) text <- paste(text, collapse = "\n")
  if (is.na(text) || !nzchar(text)) return(character(0))

  lines <- split_lines_exact(text)
  if (!length(lines)) return(character(0))

  start <- 1L
  if (grepl("^---\\s*$", lines[1])) {
    end <- which(grepl("^(---|\\.\\.\\.)\\s*$", lines[-1]))
    if (length(end)) start <- end[1] + 2L
  }
  if (start > length(lines)) return(character(0))

  in_fence <- FALSE
  fence_char <- ""
  fence_len <- 0L
  refs <- character(0)

  for (i in seq.int(start, length(lines))) {
    line <- lines[i]
    if (!in_fence) {
      fm <- regexec("^\\s*(`{3,}|~{3,})", line, perl = TRUE)
      fg <- regmatches(line, fm)[[1]]
      if (length(fg) >= 2L) {
        in_fence <- TRUE
        fence_char <- substr(fg[2], 1L, 1L)
        fence_len <- nchar(fg[2])
        next
      }
    } else {
      close_pat <- paste0("^\\s*", fence_char, "{", fence_len, ",}\\s*$")
      if (grepl(close_pat, line, perl = TRUE)) {
        in_fence <- FALSE
      }
      next
    }

    # Skip inline code spans so examples like `![](foo.png)` are not flagged.
    scan_line <- gsub("`[^`]+`", "", line, perl = TRUE)
    m <- gregexpr("!\\[[^\\]]*\\]\\(([^)\\s]+)", scan_line, perl = TRUE)
    hits <- regmatches(scan_line, m)[[1]]
    if (length(hits)) {
      imgs <- sub("^!\\[[^\\]]*\\]\\(([^)\\s]+)$", "\\1", hits, perl = TRUE)
      refs <- c(refs, imgs)
    }
  }

  unique(refs[nzchar(refs)])
}

# Lexically normalize a repo-relative path; returns NULL if it escapes the repo.
normalize_repo_rel <- function(p) {
  p <- gsub("\\\\", "/", p %||% "")
  p <- sub("^/+", "", p)
  if (!nzchar(p)) return(NULL)
  parts <- strsplit(p, "/", fixed = TRUE)[[1]]
  stack <- character(0)
  for (seg in parts) {
    if (!nzchar(seg) || identical(seg, ".")) next
    if (identical(seg, "..")) {
      if (!length(stack)) return(NULL)
      stack <- stack[-length(stack)]
    } else {
      stack <- c(stack, seg)
    }
  }
  if (!length(stack)) return(NULL)
  paste(stack, collapse = "/")
}

resolve_asset_repo_paths <- function(img, doc_rel_dir) {
  clean <- gsub("\\\\", "/", img)
  cands <- character(0)
  if (!startsWith(clean, "/")) {
    joined <- if (nzchar(doc_rel_dir) && !identical(doc_rel_dir, ".")) {
      paste0(doc_rel_dir, "/", clean)
    } else {
      clean
    }
    n1 <- normalize_repo_rel(joined)
    if (!is.null(n1)) cands <- c(cands, n1)
  }
  n2 <- normalize_repo_rel(clean)
  if (!is.null(n2)) cands <- c(cands, n2)
  unique(cands)
}

read_asset_at_ref <- function(ref, cands, repo_norm) {
  if (is.null(ref) || !nzchar(ref) || !length(cands)) return(NULL)
  eff_ref <- if (identical(ref, "EDITOR")) "WORKTREE" else ref
  for (cand in cands) {
    bytes <- git_read_raw(eff_ref, cand, repo_norm)
    if (!is.null(bytes) && length(bytes) > 0L) {
      return(list(bytes = bytes, path = cand))
    }
  }
  NULL
}

# Scan a Quarto/Markdown document for referenced relative image paths that do
# not exist on disk and (when base_ref/compare_ref are given) build capped
# base64 data-URI previews for inline visual comparison.
doc_assets_for_file <- function(file, repo, text = NULL, base_text = NULL,
                                base_ref = NULL, compare_ref = NULL,
                                max_bytes = 1500000L, max_images = 6L) {
  ext <- tolower(file_ext(file %||% ""))
  if (!(ext %in% DOC_ASSET_EXT)) return(NULL)

  refs_new <- extract_doc_image_refs(text)
  refs_old <- extract_doc_image_refs(base_text)
  if (!length(refs_new) && !length(refs_old)) return(NULL)

  repo_norm <- normalizePath(repo, winslash = "/", mustWork = FALSE)
  doc_dir <- dirname(file.path(repo_norm, file))

  missing_images <- character(0)
  for (img in refs_new) {
    if (grepl("^(?:https?://|data:|#|//)", img, ignore.case = TRUE, perl = TRUE)) next
    rel_img <- sub("^/+", "", img)
    cands <- unique(c(
      file.path(doc_dir, img),
      file.path(repo_norm, rel_img)
    ))
    found <- any(vapply(cands, function(p) file.exists(p) && !dir.exists(p), logical(1)))
    if (!found) missing_images <- c(missing_images, img)
  }
  missing_images <- unique(missing_images)

  previews <- list()
  if (!is.null(base_ref) || !is.null(compare_ref)) {
    doc_rel_dir <- dirname(gsub("\\\\", "/", file %||% ""))
    all_refs <- unique(c(refs_new, refs_old))
    for (img in all_refs) {
      if (length(previews) >= max_images) break
      if (grepl("^(?:https?://|data:|#|//)", img, ignore.case = TRUE, perl = TRUE)) next
      if (!is_image(img)) next
      cands <- resolve_asset_repo_paths(img, doc_rel_dir)
      if (!length(cands)) next
      b_hit <- read_asset_at_ref(base_ref, cands, repo_norm)
      c_hit <- read_asset_at_ref(compare_ref, cands, repo_norm)
      b_enc <- if (!is.null(b_hit)) encode_image_data_uri(b_hit$bytes, b_hit$path, max_bytes = max_bytes, fallback_path = img) else NULL
      c_enc <- if (!is.null(c_hit)) encode_image_data_uri(c_hit$bytes, c_hit$path, max_bytes = max_bytes, fallback_path = img) else NULL
      entry <- list()
      if (!is.null(b_enc) && !is.null(b_enc$uri)) {
        entry$base <- b_enc$uri
        entry$baseBytes <- b_enc$bytes
      }
      if (!is.null(c_enc) && !is.null(c_enc$uri)) {
        entry$compare <- c_enc$uri
        entry$compareBytes <- c_enc$bytes
      }
      if (length(entry)) previews[[img]] <- entry
    }
  }

  out <- list()
  if (length(missing_images)) out$missingImages <- I(missing_images)
  if (length(previews)) out$previews <- previews
  if (!length(out)) return(NULL)
  out
}
