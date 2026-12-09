# Review progress tracking and exportable audit records (Markdown / JSON).

file_is_reviewed <- function(st) {
  if (is.null(st)) return(FALSE)
  tot <- as.integer(st$substantiveBlocks %||% st$totalBlocks %||% 0L)
  kept <- as.integer(st$keptCount %||% 0L)
  if (tot <= 0L) return(TRUE)
  kept >= tot
}

# Build a structured review record from the gadget's live session state.
build_review_record <- function(repo, changed_df = NULL, source = "head",
                                file_states = list(), actions = list(),
                                note = "", checkpoint = NULL) {
  changed_df <- changed_df %||% data.frame(status = character(0), path = character(0),
                                           stringsAsFactors = FALSE)
  head_sha <- git_lines(c("rev-parse", "--short", "HEAD"), repo, allow_fail = TRUE)
  head_sha <- if (length(head_sha)) head_sha[1] else NA_character_
  branch <- git_head_branch(repo)

  all_paths <- unique(c(changed_df$path, names(file_states)))
  all_paths <- sort(all_paths[nzchar(all_paths)])

  undone_by_file <- list()
  for (act in actions) {
    p <- act$path %||% ""
    if (!nzchar(p)) next
    delta <- if (identical(act$type, "undo_revert")) -1L else 1L
    undone_by_file[[p]] <- max(0L, (undone_by_file[[p]] %||% 0L) + delta)
  }

  files_out <- lapply(all_paths, function(p) {
    idx <- match(p, changed_df$path)
    status <- if (!is.na(idx)) changed_df$status[idx] else ""
    st <- file_states[[p]]
    inspected <- !is.null(st)
    tot <- if (inspected) as.integer(st$totalBlocks %||% 0L) else NA_integer_
    subst <- if (inspected) as.integer(st$substantiveBlocks %||% tot) else NA_integer_
    kept <- if (inspected) as.integer(st$keptCount %||% 0L) else 0L
    undone <- as.integer(undone_by_file[[p]] %||% 0L)
    cosm <- if (inspected) as.integer(st$cosmeticBlocks %||% 0L) else 0L
    moved <- if (inspected) as.integer(st$movedPairs %||% 0L) else 0L
    mean_n <- if (inspected) as.integer(st$meaningToCheck %||% 0L) else 0L
    risks <- if (inspected && !is.null(st$risks)) st$risks else list()
    high_risks <- sum(vapply(risks, function(r) identical(r$severity, "high"), logical(1)))
    reviewed <- if (inspected) file_is_reviewed(st) else FALSE
    list(
      path = p, status = status, inspected = inspected, reviewed = reviewed,
      blocks_total = tot, blocks_substantive = subst, blocks_kept = kept,
      blocks_undone = undone, cosmetic_blocks = cosm, moved_pairs = moved,
      meaning_checks = mean_n, risk_count = length(risks),
      high_risk_count = as.integer(high_risks), risks = risks
    )
  })

  sum_int <- function(field) sum(vapply(files_out, function(f) {
    v <- f[[field]]; if (is.null(v) || is.na(v)) 0L else as.integer(v)
  }, integer(1)))

  cp_meta <- if (!is.null(checkpoint)) {
    list(sha = substr(checkpoint$sha, 1L, 7L),
         time = format(checkpoint$time, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
         message = checkpoint$message %||% "")
  } else NULL

  list(
    worddiff_version = as.character(utils::packageVersion("worddiff")),
    created_at = format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
    repository = basename(normalizePath(repo, winslash = "/", mustWork = FALSE)),
    branch = if (is.na(branch)) NULL else branch,
    head = if (is.na(head_sha)) NULL else head_sha,
    source = source,
    checkpoint = cp_meta,
    note = trimws(note %||% ""),
    summary = list(
      files_total = length(files_out),
      files_inspected = sum(vapply(files_out, function(f) isTRUE(f$inspected), logical(1))),
      files_reviewed = sum(vapply(files_out, function(f) isTRUE(f$reviewed), logical(1))),
      blocks_total = sum_int("blocks_total"),
      blocks_kept = sum_int("blocks_kept"),
      blocks_undone = sum_int("blocks_undone"),
      meaning_checks = sum_int("meaning_checks"),
      risk_flags = sum_int("risk_count"),
      high_risk_flags = sum_int("high_risk_count")
    ),
    files = files_out,
    actions = actions
  )
}

# Format a review record as GitHub-Flavored Markdown.
format_review_markdown <- function(record) {
  s <- record$summary
  lines <- c(
    paste0("# worddiff review record: ", record$repository),
    "",
    paste0("- **Date (UTC):** ", record$created_at),
    if (!is.null(record$branch) || !is.null(record$head)) {
      paste0("- **Git state:** ", paste(c(record$branch, record$head), collapse = " @ "))
    },
    if (!is.null(record$checkpoint)) {
      paste0("- **Compared against:** Checkpoint `", record$checkpoint$sha, "` (",
             record$checkpoint$time,
             if (nzchar(record$checkpoint$message)) paste0(" \u2014 ", record$checkpoint$message) else "",
             ")")
    } else {
      paste0("- **Compared against:** ", if (identical(record$source, "checkpoint")) "Checkpoint" else "HEAD")
    },
    paste0("- **Progress:** ", s$files_reviewed, " of ", s$files_total, " files reviewed (",
           s$blocks_kept, " changes kept, ", s$blocks_undone, " undone, ",
           s$risk_flags, " risk flags, ", s$meaning_checks, " meaning checks)")
  )
  if (nzchar(record$note)) {
    lines <- c(lines, paste0("- **Note:** ", record$note))
  }

  lines <- c(lines, "", "## Files", "")
  if (!length(record$files)) {
    lines <- c(lines, "_No changed or inspected files._")
  } else {
    lines <- c(lines,
      "| Status | File | Reviewed | Kept | Undone | Risks | Meaning |",
      "| --- | --- | --- | ---: | ---: | ---: | ---: |"
    )
    for (f in record$files) {
      st <- if (nzchar(f$status)) f$status else "-"
      rev <- if (isTRUE(f$reviewed)) "Yes" else if (isTRUE(f$inspected)) "In progress" else "Not opened"
      kept_str <- if (isTRUE(f$inspected)) paste0(f$blocks_kept, "/", f$blocks_total) else "-"
      risk_str <- if (f$high_risk_count > 0L) paste0(f$risk_count, " (", f$high_risk_count, " high)") else as.character(f$risk_count)
      lines <- c(lines, sprintf("| %s | `%s` | %s | %s | %d | %s | %d |",
                                st, f$path, rev, kept_str, f$blocks_undone, risk_str, f$meaning_checks))
    }
  }

  # Risk flags detail
  risk_lines <- character(0)
  for (f in record$files) {
    if (!length(f$risks)) next
    for (r in f$risks) {
      sev <- if (identical(r$severity, "high")) "HIGH" else "Check"
      risk_lines <- c(risk_lines, sprintf("- **[%s]** `%s` (line %s): %s \u2014 %s",
                                          sev, f$path, r$line %||% "?", r$title %||% "", r$detail %||% ""))
    }
  }
  if (length(risk_lines)) {
    lines <- c(lines, "", "## Risk flags", "", risk_lines)
  }

  # Disk actions log
  if (length(record$actions)) {
    lines <- c(lines, "", "## Actions taken", "")
    for (a in record$actions) {
      verb <- switch(a$type %||% "",
                     undo_block = "Undid change",
                     restore_file = "Restored deleted file",
                     undo_revert = "Restored previous file state",
                     a$type %||% "Action")
      loc <- if (!is.null(a$line) && !is.na(a$line)) paste0(" (line ", a$line, ")") else ""
      lines <- c(lines, sprintf("- %s \u2014 **%s** in `%s`%s", a$time %||% "", verb, a$path %||% "", loc))
    }
  }

  lines <- c(lines, "", paste0("_Generated by worddiff ", record$worddiff_version, "._"))
  paste(lines, collapse = "\n")
}

write_review_record <- function(record, path, format = c("markdown", "json")) {
  format <- match.arg(format)
  if (format == "markdown") {
    txt <- paste0(format_review_markdown(record), "\n")
  } else {
    txt <- paste0(jsonlite::toJSON(record, auto_unbox = TRUE, null = "null", pretty = TRUE), "\n")
  }
  write_raw_file(path, charToRaw(enc2utf8(txt)))
  invisible(path)
}
