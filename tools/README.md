# Developer tools (not part of the built package)

The viewer is plain JavaScript with no build step, in
`inst/htmlwidgets/lib/worddiff/`:

| File | What it does |
| --- | --- |
| `worddiff-engine.js` | Line diff (Myers), similarity pairing of changed lines, word diff, two- and three-way alignment, statistics |
| `worddiff-highlight.js` | Line tokenizers for R, Quarto, R Markdown, Markdown, YAML, BibTeX, LaTeX |
| `worddiff-meaning.js` | Meaning checks: prose masks, sentence pairing, rules, and the optional model in a Web Worker |
| `worddiff-risk.js` | Risk flags: citations against `.bib`, cross-references, code chunks, inline code, YAML, math, tables, figures, footnotes, callouts, shortcodes |
| `worddiff-quarto.js` | Prose-only word count, per-section change outline, and zero-dependency LaTeX math preview renderer |
| `worddiff-view.js` | Rendering, toolbar, history strip, outline strip, math modal, inline figure modal, Risks High-only filter, visual image diff, keyboard, copy and restore, meaning badges and panel |
| `worddiff.css` | Light and dark themes, colour-blind palette |

## JavaScript tests

```sh
node --test tools/js-tests/*.test.js            # engine, meaning, quarto, risk, and 2,000-line perf benchmarks
node --test positron-extension/test/*.test.js   # Positron companion extension unit tests
```

## Meaning checks in a browser

```sh
python3 tools/meaning-harness/drive.py /tmp/meaning-shots   # needs Playwright
```

This drives the viewer in headless Chromium with a stand-in for
Transformers.js (`tools/meaning-harness/stub/`), which answers from a fixed
table of sentence pairs. It checks the rules, the model readings, keyboard
navigation, the panel, a model that fails its self-check, and the download
flow. It does not exercise the real model: run `meaning_model_download()`
and open `word_diff()` on a prose file for that.

## Demo pages and screenshots

```sh
tools/demo/make-demo-repo.sh /tmp/wd-demo        # a repo with history, a rename and a conflict
node tools/demo/build-demo.js /tmp/wd-demo /tmp/wd-out
python3 -I tools/demo/shoot.py /tmp/wd-out      # needs Playwright and Chrome
```
