# RStudio addins

`word_diff_addin()` opens
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
on the active file. `word_diff_three_way_addin()` opens it in the
three-way view. `checkpoint_addin()` runs
[`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
on the active file's repository. Bind any of them to a key with *Tools
\> Modify Keyboard Shortcuts*. Positron has no Addins menu; install the
companion extension (`worddiff-positron`, available from GitHub
Releases) for an editor-toolbar button, `Ctrl+Alt+D` / `Cmd+Alt+D`
shortcut, Command Palette commands and a live checkpoint status bar, or
call
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
/
[`checkpoint()`](https://benmarwick.github.io/worddiff/reference/checkpoint.md)
from the console.

## Usage

``` r
word_diff_addin()

word_diff_three_way_addin()

checkpoint_addin()
```

## Value

`NULL`, invisibly; `checkpoint_addin()` returns the checkpoint's commit
id, invisibly.
