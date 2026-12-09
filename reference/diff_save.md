# Save a diff as one self-contained HTML file

The file opens in any browser without R, so it can be emailed to a
supervisor or co-author. Keyboard navigation, view switching, copying
and the meaning-check rules all work offline; the optional meaning model
does not travel with the file.

## Usage

``` r
diff_save(x, file, title = NULL)
```

## Arguments

- x:

  A widget from
  [`diff_refs()`](https://benmarwick.github.io/worddiff/reference/diff_refs.md)
  or
  [`diff_texts()`](https://benmarwick.github.io/worddiff/reference/diff_texts.md).

- file:

  Path of the HTML file to write.

- title:

  Page title. Defaults to the file name being compared.

## Value

`file`, invisibly.

## Examples

``` r
out <- tempfile(fileext = ".html")
diff_save(diff_texts("a b c", "a B c"), out)
unlink(out)
```
