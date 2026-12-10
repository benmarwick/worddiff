## R CMD check results

0 errors | 0 warnings | 1 note

* This is a new release (first submission to CRAN).

Local `devtools::check(args = c("--as-cran", "--no-manual"))` on Windows 10
(R 4.5.0) passed with 0 errors, 0 warnings, and 0 notes.

## Test environments

* Local Windows 10 x64 (build 19045), R 4.5.0
* win-builder (`win-builder.r-project.org`), R-devel: checked and built (0
  errors, 0 warnings, 1 note: new submission)
* macOS builder (`mac.r-project.org`), Apple M1 (`r-release-macosx-arm64`,
  R 4.6.1 Patched): `Status: OK` (0 errors, 0 warnings, 0 notes, including PDF
  manual)
* GitHub Actions (`.github/workflows/R-CMD-check.yaml`):
  * `ubuntu-latest` (R-release, R-devel, R-oldrel-1)
  * `macos-15-intel` (R-release)
  * `windows-latest` (R-release)

## Notes for CRAN reviewers

* `SystemRequirements: git`: examples, tests, and the vignette that invoke
  `git` check `nzchar(Sys.which("git"))` and operate exclusively inside
  `tempdir()`, cleaning up after themselves.
* Optional local meaning model: `meaning_model_download()` downloads the
  optional ONNX model into `tools::R_user_dir("worddiff", "cache")` only
  when explicitly requested by the user; nothing is downloaded or written
  outside `tempdir()` during package load, examples, tests, or vignettes.
* Source tarball size is under 1 MB (well under the 5 MB limit).

## Downstream dependencies

This is a new release; there are no reverse dependencies.
