# Worddiff for Positron

A lightweight companion extension for [Positron](https://positron.posit.co/) that adds RStudio-addin convenience for the [`worddiff`](https://benmarwick.github.io/worddiff/) R package—no console typing required.

## Features

- **Editor toolbar button (`$(diff)`)** on `.qmd`, `.Rmd`, `.md`, `.R`, `.yml`, `.bib`, `.tex`, `.txt`, `.docx`, and image files (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`).
- **Command Palette & Context Menus** (Editor, Explorer, and Source Control):
  - **Worddiff: Diff Active File** (`Ctrl+Alt+D` / `Cmd+Alt+D`)
  - **Worddiff: Diff Against Checkpoint** (`base = "CHECKPOINT"`)
  - **Worddiff: Three-Way Diff Active File** (`three_way = TRUE`)
  - **Worddiff: Set Checkpoint** (`worddiff::checkpoint()`)
  - **Worddiff: Remove Checkpoint** (`worddiff::checkpoint_remove()`)
  - **Worddiff: Export Self-Contained HTML Diff...** (`worddiff::diff_save()`)
- **Live Checkpoint Status Bar**: displays `Worddiff` (or `Worddiff: Checkpoint` when `refs/worddiff/checkpoint` is active) with a quick-action menu.
- **Unsaved edits prompt**: optionally prompts to save dirty editors before diffing (`worddiff.saveBeforeDiff`).

## Prerequisites

Install the `worddiff` R package in the R interpreter used by Positron:

```r
# install.packages("pak")
pak::pak("benmarwick/worddiff")
```

## Build & Install Locally

```sh
cd positron-extension
npx @vscode/vsce package
positron --install-extension worddiff-positron-0.1.0.vsix
```

Or run the unit tests (zero npm dependencies required):

```sh
node --test positron-extension/test/*.test.js
```

## Publish to Open VSX (for Positron's Extensions sidebar)

Positron searches the [Open VSX Registry](https://open-vsx.org/). To publish:

1. Sign in at <https://open-vsx.org/> with GitHub, claim the `benmarwick`
   namespace, and create an access token (`OVSX_PAT`).
2. Either publish locally:
   ```sh
   cd positron-extension
   npx --yes @vscode/vsce package
   npx --yes ovsx publish worddiff-positron-0.1.0.vsix -p "$OVSX_PAT"
   ```
   Or save `OVSX_PAT` as a repository secret on GitHub and run the
   **publish-positron-extension** workflow (or push a `positron-v0.1.0` tag).

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `worddiff.viewer` | `"auto"` | `"auto"` (Positron Viewer pane), `"pane"`, or `"browser"` (pop out directly) |
| `worddiff.saveBeforeDiff` | `"prompt"` | `"prompt"`, `"always"`, or `"never"` when the active file has unsaved edits |
| `worddiff.showStatusBar` | `true` | Show the Worddiff status bar button and checkpoint indicator |
