# Package index

## Interactive viewer and addins

Browse a file’s history interactively in RStudio, Positron or a browser.

- [`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
  : Browse word-level diffs of a file through its git history
- [`word_diff_addin()`](https://benmarwick.github.io/worddiff/reference/word_diff_addin.md)
  [`word_diff_three_way_addin()`](https://benmarwick.github.io/worddiff/reference/word_diff_addin.md)
  [`checkpoint_addin()`](https://benmarwick.github.io/worddiff/reference/word_diff_addin.md)
  : RStudio addins

## Checkpoints

Snapshot the working tree before you or an AI assistant make edits.

- [`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  [`checkpoint_info()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  [`checkpoint_files()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  [`checkpoint_remove()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
  : Set a checkpoint before you, or an AI assistant, edit files

## Widgets, sharing and Shiny

Build standalone diff widgets, save self-contained HTML or embed in
Shiny.

- [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
  : Word-level diff of a file between two points in its git history
- [`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md)
  : Word-level diff of two (or three) texts
- [`diff_save()`](https://benmarwick.github.io/worddiff/reference/diff_save.md)
  : Save a diff as one self-contained HTML file
- [`worddiffOutput()`](https://benmarwick.github.io/worddiff/reference/worddiff-shiny.md)
  [`renderWorddiff()`](https://benmarwick.github.io/worddiff/reference/worddiff-shiny.md)
  : Shiny bindings for worddiff

## Meaning checks

Manage the optional local entailment model used in the viewer.

- [`meaning_model_dir()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  [`meaning_model_status()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  [`meaning_model_download()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  [`meaning_model_remove()`](https://benmarwick.github.io/worddiff/reference/meaning-model.md)
  : Meaning checks and the optional meaning model
