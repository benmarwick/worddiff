# Meaning checks and the optional meaning model

The viewer flags changed sentences whose meaning may have moved: a
negation added or dropped, an opposite word, a reversed comparison sign,
a hedge removed or added, an association turned into a cause, a wider or
narrower quantifier, or a changed number. These rules always run, need
nothing installed, and also work in saved HTML files and knitted
documents. Click a badge or the highlighted words (or press `m` and `M`)
to step through the checks.

## Usage

``` r
meaning_model_dir()

meaning_model_status()

meaning_model_download(force = FALSE, quiet = FALSE, webgpu = FALSE)

meaning_model_remove()
```

## Arguments

- force:

  Download again even if the files are already present.

- quiet:

  Suppress progress messages.

- webgpu:

  Optional WebGPU weights to download alongside the default quantized
  WASM weights: `FALSE` (default, WASM `q8` only, ~125 MB), `TRUE` or
  `"fp16"` (adds `model_fp16.onnx`, ~143 MB, for GPUs with `shader-f16`
  such as Apple Silicon or RTX 20+), `"q4"` (adds `model_q4.onnx`, ~230
  MB, works on all WebGPU GPUs), or `"fp32"` (adds `model.onnx`, ~284
  MB, works on all WebGPU GPUs). The worker always falls back
  automatically to WASM (`q8`) if WebGPU is unavailable or fails its
  self-check.

## Value

`meaning_model_download()` returns the model folder, invisibly.
`meaning_model_status()` returns a list with `ready` (`TRUE` when every
required file is present), `webgpu` (`TRUE` when any WebGPU weights are
also present), `webgpu_dtypes` (character vector of installed WebGPU
weight precisions, e.g. `"fp16"`, `"q4"`, `"fp32"`), `dir`, `files` (a
data frame of files, whether each is present and its size in bytes) and
`size` (total bytes). `meaning_model_dir()` returns the folder path.
`meaning_model_remove()` returns `TRUE`, invisibly, if the folder is
gone.

## Details

An optional small entailment model, nli-deberta-v3-xsmall, can read each
changed pair of sentences in both directions and catch rewordings the
rules miss. It runs inside the
[`word_diff()`](https://benmarwick.github.io/worddiff/reference/word_diff.md)
viewer, on your computer, with Transformers.js v4 (WASM by default, with
optional WebGPU acceleration); your text is never sent anywhere. The
model is not part of the package: `meaning_model_download()` fetches it
once (about 125 MB, from Hugging Face and jsDelivr) into
`meaning_model_dir()`. Nothing is downloaded unless you call it or press
*Download* in the viewer's meaning panel.

Both stages give hints to check, not verdicts. The rules see exact words
only. The model recognises strict logical implication, so it is often
unsure, and it reads English only.

To fetch the files from a mirror, set
`options(worddiff.meaning_cdn = , worddiff.meaning_hub = )` to the base
URLs that stand in for jsDelivr's Transformers.js folder and the model's
Hugging Face folder (and optionally `worddiff.meaning_ort_cdn` for ONNX
Runtime Web; when unset, it follows `worddiff.meaning_cdn`).

## Licences

The model (Xenova/nli-deberta-v3-xsmall, an ONNX conversion of
cross-encoder/nli-deberta-v3-xsmall) and Transformers.js are licensed
under Apache-2.0; ONNX Runtime Web is licensed under MIT. They are
downloaded to your computer, not distributed with worddiff.

## Examples

``` r
meaning_model_status()$ready
#> [1] FALSE
if (interactive()) {
  meaning_model_download()
  word_diff("paper.qmd")
}
```
