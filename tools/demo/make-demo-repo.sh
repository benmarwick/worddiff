#!/usr/bin/env bash
# Builds a small git repository with a Quarto chapter, an R script and a
# merge conflict, for exercising worddiff. Usage: make-demo-repo.sh DIR
set -euo pipefail
D="$1"; rm -rf "$D"; mkdir -p "$D/analysis" "$D/R"; cd "$D"
git init -q -b main
git config user.name "Ben Marwick"; git config user.email "ben@example.org"
c() { GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" git commit -qam "$2" 2>/dev/null || { git add -A; GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" git commit -qm "$2"; }; }

cat > analysis/chapter-2.qmd <<'Q'
---
title: "Chapter 2: Site survey"
author: "B. Marwick"
format: html
execute:
  echo: false
---

# Methods {#sec-methods}

We sampled 40 sites in 2019 across the upper river valley. Each site was recorded with a handheld GPS and photographed from four directions.

Artefact density was estimated from surface collections in 2 x 2 m squares, following the protocol in @smith2020.

```{r}
#| label: fig-density
#| fig-cap: "Artefact density by site."
library(ggplot2)
sites <- read.csv("data/sites.csv")
fit <- lm(density ~ elevation, data = sites)
ggplot(sites, aes(elevation, density)) + geom_point()
```

## Results

Results are shown below. Density declines with elevation (@fig-density).

Most artefacts were flaked stone, with a small number of ceramic sherds.
Q
cat > R/fit-models.R <<'R'
# Fit density models for the survey chapter
library(dplyr)

read_sites <- function(path = "data/sites.csv") {
  read.csv(path, stringsAsFactors = FALSE)
}

fit_density <- function(sites) {
  lm(density ~ elevation, data = sites)
}

sites <- read_sites()
fit <- fit_density(sites)
summary(fit)
R
git add -A; c "2026-11-02T10:12:00" "Start survey chapter"

perl -0pi -e 's/We sampled 40 sites in 2019 across/We sampled 42 sites in 2019 and 2020 across/' analysis/chapter-2.qmd
perl -0pi -e 's/following the protocol in \@smith2020\./following the protocol in \@smith2020 and \@lee2021./' analysis/chapter-2.qmd
c "2026-11-09T15:40:00" "Add 2020 field season"

cat > R/fit-models.R <<'R'
# Fit density models for the survey chapter
library(dplyr)

read_sites <- function(path = "data/sites.csv") {
  read.csv(path, stringsAsFactors = FALSE) |>
    filter(!is.na(density), season %in% c(2019, 2020))
}

fit_density <- function(sites, formula = density ~ elevation + slope) {
  lm(formula, data = sites)
}

sites <- read_sites()
fit <- fit_density(sites)
summary(fit)
broom::tidy(fit)
R
c "2026-11-16T09:05:00" "Add slope to density model"

perl -0pi -e 's/fit <- lm\(density ~ elevation, data = sites\)/fit <- lm(density ~ elevation + slope, data = sites)/' analysis/chapter-2.qmd
perl -0pi -e 's/Results are shown below\. Density declines with elevation \(\@fig-density\)\./Density declines with elevation and, more weakly, with slope (\@fig-density)./' analysis/chapter-2.qmd
c "2026-11-23T11:30:00" "Revise results paragraph"

# a branch from a co-author
git checkout -q -b coauthor
perl -0pi -e 's/Most artefacts were flaked stone, with a small number of ceramic sherds\./Most artefacts were flaked stone (87%), with a small number of ceramic sherds and one glass bead./' analysis/chapter-2.qmd
perl -0pi -e 's/Each site was recorded with a handheld GPS/Each site was recorded with a differential GPS/' analysis/chapter-2.qmd
c "2026-11-25T14:00:00" "Co-author edits to methods and results"
git checkout -q main
perl -0pi -e 's/Most artefacts were flaked stone, with a small number of ceramic sherds\./Most artefacts were flaked stone, with ceramic sherds at three sites./' analysis/chapter-2.qmd
perl -0pi -e 's/across the upper river valley\./across the upper river valley, stratified by elevation band./' analysis/chapter-2.qmd
c "2026-11-30T16:20:00" "Tighten artefact summary"

# uncommitted edits in the working tree
perl -0pi -e 's/photographed from four directions\./photographed from four directions. Site boundaries were drawn where surface artefacts fell below one per square metre./' analysis/chapter-2.qmd
perl -0pi -e 's/## Results/## Results\n\nTable 1 summarises the survey by elevation band./' analysis/chapter-2.qmd
echo "done: $D"
