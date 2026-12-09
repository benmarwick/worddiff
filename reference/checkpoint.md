# Set a checkpoint before you, or an AI assistant, edit files

`checkpoint()` takes a snapshot of every file in the working tree
(tracked and untracked, not ignored) and stores it as a commit under
`refs/worddiff/checkpoint`. Your branch, the staging area (git index)
and the files on disk are not changed, and the snapshot does not show up
in `git log` or get pushed.

## Usage

``` r
checkpoint(message = "worddiff checkpoint", repo = ".")

checkpoint_info(repo = ".")

checkpoint_files(repo = ".")

checkpoint_remove(repo = ".")
```

## Arguments

- message:

  A note stored with the checkpoint.

- repo:

  A path inside the git repository.

## Value

`checkpoint()` returns the checkpoint's commit id, invisibly.
`checkpoint_info()` returns a list (`sha`, `time`, `message`), or NULL
when there is no checkpoint. `checkpoint_files()` returns a data frame
with columns `status` (`"A"` added, `"M"` modified, `"D"` deleted, `"R"`
renamed) and `path`. `checkpoint_remove()` returns TRUE if a checkpoint
was removed, invisibly.

## Details

Afterwards, pick *Checkpoint* in the version dropdowns of
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md),
or call `word_diff(base = "CHECKPOINT")`, to see everything changed
since. `checkpoint_files()` lists the files that differ. A new
checkpoint replaces the old one; earlier ones stay in the ref's reflog.

## Examples

``` r
if (nzchar(Sys.which("git"))) {
  dir <- file.path(tempdir(), "checkpoint-example")
  dir.create(dir)
  system2("git", c("-C", shQuote(dir), "init", "-q"))
  writeLines("We sampled 40 sites.", file.path(dir, "notes.md"))
  checkpoint(repo = dir)
  writeLines("We sampled 42 sites.", file.path(dir, "notes.md"))
  checkpoint_files(repo = dir)
  checkpoint_remove(repo = dir)
  unlink(dir, recursive = TRUE)
}
```
