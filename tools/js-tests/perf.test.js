'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const E = require('../../inst/htmlwidgets/lib/worddiff/worddiff-engine.js');
const Q = require('../../inst/htmlwidgets/lib/worddiff/worddiff-quarto.js');
const R = require('../../inst/htmlwidgets/lib/worddiff/worddiff-risk.js');
const M = require('../../inst/htmlwidgets/lib/worddiff/worddiff-meaning.js');

/* ------------------------------------------------------------------ */
/* Realistic ~2,000-line Quarto manuscript stress fixture              */
/* ------------------------------------------------------------------ */

function buildQuartoManuscript() {
  const bibKeys = [];
  for (let i = 1; i <= 55; i++) bibKeys.push('author' + (2000 + i));

  const base = [];
  const side = [];

  function both(arr) {
    for (let i = 0; i < arr.length; i++) {
      base.push(arr[i]);
      side.push(arr[i]);
    }
  }
  function diff(a, b) {
    for (let i = 0; i < a.length; i++) base.push(a[i]);
    for (let i = 0; i < b.length; i++) side.push(b[i]);
  }

  // Complex YAML front matter: nested keys, comments, block scalars (| and >)
  diff([
    '---',
    '# Manuscript YAML configuration',
    'title: "Longitudinal Archaeological Analysis of Coastal Settlements"',
    'subtitle: >',
    '  A multi-regional synthesis of radiocarbon dates',
    '  and ceramic assemblages across forty coastal sites',
    'author:',
    '  - name: Jane Researcher',
    '    affiliation: University of Example',
    '    orcid: 0000-0001-2345-6789',
    '  - name: Alex Analyst',
    '    affiliation: Institute of Field Studies',
    'abstract: |',
    '  We examine coastal settlement dynamics across 40 excavated sites.',
    '  All radiocarbon calibrations rely on the IntCal20 terrestrial curve.',
    '  Regional ceramic seriation spans four occupational phases.',
    'bibliography: references.bib',
    'csl: nature.csl',
    'execute:',
    '  echo: false',
    '  eval: true',
    '  warning: false',
    '  freeze: auto',
    'format:',
    '  html:',
    '    toc: true',
    '    number-sections: true',
    '  pdf:',
    '    documentclass: article',
    '---',
    ''
  ], [
    '---',
    '# Manuscript YAML configuration',
    'title: "Longitudinal Archaeological Analysis of Coastal Settlements (Revised)"',
    'subtitle: >',
    '  A multi-regional synthesis of radiocarbon dates',
    '  and ceramic assemblages across forty-two coastal sites',
    'author:',
    '  - name: Jane Researcher',
    '    affiliation: University of Example',
    '    orcid: 0000-0001-2345-6789',
    '  - name: Alex Analyst',
    '    affiliation: Institute of Field Studies',
    'abstract: |',
    '  We examine coastal settlement dynamics across 42 excavated sites.',
    '  All radiocarbon calibrations rely on the IntCal20 terrestrial curve.',
    '  Regional ceramic seriation spans four occupational phases.',
    'bibliography: references.bib',
    'csl: nature.csl',
    'execute:',
    '  echo: false',
    '  eval: false',
    '  warning: false',
    '  freeze: auto',
    'format:',
    '  html:',
    '    toc: true',
    '    number-sections: true',
    '  pdf:',
    '    documentclass: article',
    '---',
    ''
  ]);

  // LaTeX macro definitions used in math expressions
  both([
    '\\newcommand{\\E}[1]{\\mathbb{E}\\left[#1\\right]}',
    '\\newcommand{\\Var}[1]{\\mathrm{Var}\\left(#1\\right)}',
    ''
  ]);

  const movedExact = [
    'Excavation units were laid out on a stratified two-meter grid aligned to magnetic north across the lower river terrace.',
    'All excavated sediment was dry-screened through 3 mm mesh and bulk flotation samples were collected from intact hearth features.'
  ];
  const movedEditedBase = [
    'Ceramic temper composition varied substantially between inland upland hamlets and estuarine fishing camps during the late phase.',
    'Petrographic thin sections confirmed that shell-tempered wares were produced locally rather than imported along coastal exchange routes.'
  ];
  const movedEditedSide = [
    'Ceramic temper composition varied substantially between inland upland hamlets and estuarine fishing camps during the final phase.',
    'Petrographic thin sections confirmed that shell-tempered wares were produced locally rather than imported along coastal exchange routes.'
  ];

  // 30 sections (# to ####) -> ~2,000 lines total
  const levels = ['#', '##', '###', '####'];
  for (let s = 1; s <= 30; s++) {
    const lvl = levels[(s - 1) % levels.length];
    const secId = 'sec-part-' + s;
    const heading = (s % 4 === 0)
      ? lvl + ' Section ' + s + ' Analysis ## {#' + secId + ' .unnumbered}'
      : lvl + ' Section ' + s + ' Regional Findings {#' + secId + '}';
    both([heading, '']);

    // Moved paragraphs surrounded by unchanged anchors (exact: sec 2 -> sec 22; edited: sec 5 -> sec 27)
    if (s === 2) {
      both(['Survey protocol overview for coastal sector 2.', '']);
      diff(movedExact.concat(['']), []);
      both(['Field sampling logs for coastal sector 2 remain archived.', '']);
    }
    if (s === 5) {
      both(['Ceramic fabric summary for coastal sector 5.', '']);
      diff(movedEditedBase.concat(['']), []);
      both(['Thin-section micrographs for sector 5 are catalogued separately.', '']);
    }
    if (s === 22) {
      both(['Relocated excavation methodology summary for sector 22.', '']);
      diff([], movedExact.concat(['']));
      both(['Additional screening notes for sector 22 follow below.', '']);
    }
    if (s === 27) {
      both(['Relocated petrographic notes for coastal sector 27.', '']);
      diff([], movedEditedSide.concat(['']));
      both(['Supplemental sherd measurements for sector 27 follow below.', '']);
    }

    const c1 = '@' + bibKeys[(s * 2) % bibKeys.length];
    const c2 = '@' + bibKeys[(s * 2 + 1) % bibKeys.length];
    const c3 = '@' + bibKeys[(s * 2 + 2) % bibKeys.length];

    // Prose with citations, inline math vs escaped currency, inline code, footnotes, links
    if (s % 3 === 1) {
      diff([
        'Earlier regional syntheses [' + c1 + '; ' + c2 + '] suggested that settlement density may have declined after 1200 CE.',
        'Field budgets averaged \\$100 per trench ($50 to $120 in remote bays), while calibration error satisfied $x < y$ with $p < 0.05$.',
        'Our summary estimate was `r round(mean(depth_' + s + '), 2)` meters and `{python} pct_' + s + '` across `n = 12` trenches[^fn' + s + '].',
        'See [the archive](https://example.org/archive/sec-' + s + ') and @sec-part-1 for baseline stratigraphy.',
        ''
      ], [
        'Earlier regional syntheses [' + c1 + '; ' + c3 + (s === 7 ? '; @missing2029' : '') + '] proved that settlement density increased after 1200 CE.',
        'Field budgets averaged \\$110 per trench ($60 to $130 in remote bays), while calibration error satisfied $x < y$ with $p \\geq 0.05$.',
        (s === 4
          ? 'Our summary estimate was 4.85 meters and `{python} pct_' + s + '` across `n = 12` trenches[^fn' + s + '].'
          : 'Our summary estimate was `r round(median(depth_' + s + '), 2)` meters and `{python} pct_' + s + '` across `n = 12` trenches[^fn' + s + '].'),
        'See [the archive](https://example.org/archive/sec-' + s + ') and @sec-part-1 for baseline stratigraphy.',
        ''
      ]);
    } else if (s % 3 === 2) {
      // Cosmetic re-wrapping block
      diff([
        'Stratigraphic profiles from trench group ' + s + ' reveal alternating layers of',
        'windblown silt, charcoal lenses, and dense shell midden deposits spanning',
        'nearly four centuries of continuous seasonal occupation [' + c1 + '].',
        ''
      ], [
        'Stratigraphic profiles from trench group ' + s + ' reveal alternating layers of windblown silt, charcoal lenses, and dense shell midden deposits spanning nearly four centuries of continuous seasonal occupation [' + c1 + '].',
        ''
      ]);
    } else {
      both([
        'Stable benchmark prose for section ' + s + ' citing [' + c1 + '; ' + c2 + '] with cost \\$250 and inline math $\\alpha + \\beta = 1$.',
        'Contact data-team@example.org or inspect `mean_val` in the repository for raw measurements[^fn' + s + '].',
        'Another detailed paragraph describing ceramic typology, lithic reduction sequences, and faunal remains from sector ' + s + '.',
        'Assemblage diversity indices remained stable across consecutive occupational horizons without abrupt technological turnover.',
        ''
      ]);
    }

    // Multi-line HTML comment
    both([
      '<!-- Internal reviewer note for section ' + s,
      'Check calibration offsets and verify table rounding before submission.',
      '-->',
      ''
    ]);

    // Nested Quarto fenced divs / callouts (:::: containing :::)
    if (s % 2 === 0) {
      diff([
        ':::: {.panel-tabset}',
        '::: {.callout-note}',
        '#### Calibration note ' + s,
        'Marine reservoir corrections follow [' + c2 + '] with local delta-R adjustments.',
        ':::',
        '::::',
        ''
      ], [
        ':::: {.panel-tabset}',
        (s % 6 === 0 ? '::: {.callout-warning}' : '::: {.callout-note}'),
        '#### Calibration note ' + s,
        'Marine reservoir corrections follow [' + c2 + '] with local delta-R adjustments.',
        ':::',
        '::::',
        ''
      ]);
    }

    // Multi-line display math ($$ ... $$ with aligned, nested \frac, \sqrt[n]{x}, {#eq-id}, and \begin{align})
    if (s % 4 === 1) {
      diff([
        '$$',
        '\\begin{aligned}',
        '\\hat{y}_i &= \\beta_0 + \\frac{\\frac{\\alpha_i}{\\sigma_i}}{\\sqrt[3]{n_i}} + \\bar{x}_i \\\\',
        '\\tilde{\\epsilon}_i &\\sim \\mathcal{N}\\left(0, \\{ \\sigma^2 \\}\\right)',
        '\\end{aligned}',
        '$$ {#eq-model-' + s + '}',
        ''
      ], [
        '$$',
        '\\begin{aligned}',
        '\\hat{y}_i &= \\beta_0 - \\frac{\\frac{\\alpha_i}{\\sigma_i}}{\\sqrt[3]{n_i}} + \\bar{x}_i \\\\',
        '\\tilde{\\epsilon}_i &\\sim \\mathcal{N}\\left(0, \\{ \\sigma^2 \\}\\right)',
        '\\end{aligned}',
        '$$ {#eq-model-' + s + '}',
        ''
      ]);
    } else if (s % 4 === 3) {
      both([
        '\\begin{align}',
        'R_' + s + ' &= \\sum_{i=1}^{n} \\mathrm{depth}_i \\cdot \\text{weight}_i \\\\',
        'S_' + s + ' &= \\int_0^1 x^2 \\, \\mathrm{d}x',
        '\\end{align}',
        ''
      ]);
    }

    // Multi-line pipe table with escaped pipes \|
    if (s % 3 === 0) {
      diff([
        '| Site | Expression | Mean | SD |',
        '|:-----|:-----------|-----:|---:|',
        '| North-' + s + ' | a \\| b | 12.4 | 1.8 |',
        '| South-' + s + ' | c \\| d | 9.6 | 1.2 |',
        '| East-' + s + ' | e \\| f | 14.1 | 2.1 |',
        ''
      ], [
        '| Site | Expression | Mean | SD |',
        '|:-----|:-----------|-----:|---:|',
        '| North-' + s + ' | a \\| b | 13.1 | 1.8 |',
        '| South-' + s + ' | c \\| d | 9.6 | 1.2 |',
        '| East-' + s + ' | e \\| f | 14.1 | 2.1 |',
        ''
      ]);
    }

    // Code chunks (r, python, bash) with #| options
    const langs = ['r', 'python', 'bash'];
    const chLang = langs[s % 3];
    if (s % 5 === 0) {
      diff([
        '```{' + chLang + '}',
        '#| label: fig-sec-' + s,
        '#| eval: true',
        '#| fig-cap: "Distribution for sector ' + s + '"',
        '# Comment inside code chunk is not a heading',
        'val_' + s + ' = 10 + ' + s,
        'res_' + s + ' = val_' + s + ' * 2',
        '```',
        ''
      ], [
        '```{' + chLang + '}',
        '#| label: fig-sec-' + s,
        '#| eval: true',
        '#| fig-cap: "Distribution for sector ' + s + '"',
        '# Comment inside code chunk is not a heading',
        'val_' + s + ' = 12 + ' + s,
        'res_' + s + ' = val_' + s + ' * 2',
        '```',
        ''
      ]);
    } else {
      both([
        '```{' + chLang + '}',
        '#| label: chunk-sec-' + s,
        '#| echo: false',
        '# Not a markdown heading inside chunk ' + s,
        'x_' + s + ' = ' + (s * 3),
        '```',
        ''
      ]);
    }

    // 4-backtick and ~~~ fences with inner # headings
    if (s % 6 === 0) {
      both([
        '````markdown',
        '```{r}',
        '# Fake heading inside 4-backtick fence',
        '1 + 1',
        '```',
        '````',
        '',
        '~~~bash',
        '# Fake heading inside tilde fence',
        'echo "ok"',
        '~~~',
        ''
      ]);
    }

    // Shortcodes & figures
    if (s % 9 === 0) {
      diff([
        '{{< include _appendix_' + s + '_v1.qmd >}}',
        '![Stratigraphic profile for section ' + s + '](figs/profile_' + s + '.png)',
        ''
      ], [
        '{{< include _appendix_' + s + '_v2.qmd >}}',
        '![Updated stratigraphic profile for section ' + s + '](figs/profile_' + s + '.png)',
        ''
      ]);
    }

    // Realistic prose paragraphs (to bring manuscript cleanly to ~2,000 lines)
    for (let p = 1; p <= 8; p++) {
      both([
        'Radiocarbon sample batch ' + s + '-' + p + ' yielded calibrated age ranges consistent with the regional ceramic seriation.',
        'Botanical macroremains included charred hazelnut shells, wild tubers, and coastal sedges recovered from domestic hearths.',
        'Zooarchaeological counts indicate a sustained reliance on intertidal shellfish supplemented by nearshore marine fish and deer.',
        ''
      ]);
    }

    // Footnote definition
    both([
      '[^fn' + s + ']: Detailed laboratory measurements for section ' + s + ' are archived in the supplement.',
      ''
    ]);
  }

  return { base: base.join('\n'), side: side.join('\n'), bibKeys: bibKeys };
}

function checkCoverage(res) {
  for (let p = 0; p < res.lines.length; p++) {
    const seen = [];
    for (let r = 0; r < res.rows.length; r++) {
      const c = res.rows[r].cells[p];
      if (c.line !== null) seen.push(c.line);
    }
    assert.strictEqual(seen.length, res.lines[p].length, 'pane ' + p + ' line count mismatch');
    for (let i = 0; i < seen.length; i++) {
      assert.strictEqual(seen[i], i, 'pane ' + p + ' out of order at ' + i);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 1. 2,000-line Quarto manuscript end-to-end benchmark & accuracy     */
/* ------------------------------------------------------------------ */

test('2,000-line Quarto manuscript full analysis stays well under 500 ms and produces accurate results', () => {
  const ms = buildQuartoManuscript();
  const baseLineCount = ms.base.split('\n').length;
  const sideLineCount = ms.side.split('\n').length;
  assert.ok(baseLineCount >= 1800, 'fixture should be >= 1800 lines, got ' + baseLineCount);
  assert.ok(sideLineCount >= 1800, 'fixture should be >= 1800 lines, got ' + sideLineCount);

  const t0 = performance.now();
  const res = E.compute({ base: ms.base, sides: [ms.side] });
  const tDiff = performance.now() - t0;

  const t1 = performance.now();
  const oldWords = Q.proseWordCount(res.lines[0], 'quarto');
  const newWords = Q.proseWordCount(res.lines[1], 'quarto');
  const tProse = performance.now() - t1;

  const t2 = performance.now();
  const risk = R.analyse(
    res,
    'quarto',
    { keys: ms.bibKeys, files: ['references.bib'] },
    { missingImages: [] }
  );
  const tRisk = performance.now() - t2;

  const t3 = performance.now();
  const outline = Q.extractSections(res, 'quarto', risk);
  const tSections = performance.now() - t3;

  const t4 = performance.now();
  const mean = M.analyse(res, 'quarto');
  const tMean = performance.now() - t4;

  const totalMs = tDiff + tProse + tRisk + tSections + tMean;

  // Performance budget: entire 2,000-line manuscript pipeline well under 500 ms
  assert.ok(totalMs < 500, 'total analysis took ' + totalMs.toFixed(1) + ' ms (budget < 500 ms)');

  // Structural correctness checks
  checkCoverage(res);

  // Prose word count: reasonable, excludes YAML/math/chunks/comments/shortcodes
  assert.ok(oldWords > 5000 && newWords > 5000, 'unexpected prose counts: ' + oldWords + ', ' + newWords);

  // Sections: 1 preamble + 30 main sections + 15 callout subheadings = 46; NO fake headings from fences/YAML/comments
  assert.strictEqual(outline.hasOutline, true);
  assert.ok(outline.sections.length >= 30, 'expected >= 30 sections, got ' + outline.sections.length);
  assert.ok(!outline.sections.some(s => s.title.includes('Fake heading')), 'code-fence headings leaked into outline');
  assert.ok(!outline.sections.some(s => s.title.includes('{#sec-')), 'attribute blocks leaked into heading titles');
  assert.ok(!outline.sections.some(s => s.title.endsWith('##')), 'trailing ATX hashes leaked into heading titles');

  // Moved paragraphs (both exact and lightly edited) and cosmetic re-wrapping detected
  const exactMoves = res.blocks.filter(b => b.move && b.move.role === 'to' && b.move.exact);
  const fuzzyMoves = res.blocks.filter(b => b.move && b.move.role === 'to' && !b.move.exact);
  const rewraps = res.blocks.filter(b => b.cosmetic && b.cosmeticReason === 'rewrap');
  assert.strictEqual(exactMoves.length, 1, 'expected 1 exact moved paragraph');
  assert.strictEqual(fuzzyMoves.length, 1, 'expected 1 lightly edited moved paragraph');
  assert.ok(rewraps.length >= 8, 'expected >= 8 cosmetic rewrap blocks, got ' + rewraps.length);

  // Risk flags: YAML high, missing citation, inline hardcoded replacement, math sign flips, tables, chunks, callouts, shortcodes, figures
  const kinds = new Set(risk.items.map(i => i.kind));
  for (const k of ['yaml', 'citation', 'inline', 'math', 'table', 'chunk', 'callout', 'shortcode', 'figure']) {
    assert.ok(kinds.has(k), 'missing expected risk kind: ' + k);
  }
  assert.ok(risk.items.some(i => i.kind === 'citation' && i.severity === 'high' && i.title.includes('@missing2029')));
  assert.ok(risk.items.some(i => i.kind === 'inline' && i.severity === 'high' && i.title.includes('hardcoded')));
  assert.ok(risk.items.some(i => i.kind === 'yaml' && i.severity === 'high' && i.title.includes('execute.eval')));

  // Rendered math HTML works cleanly on every math risk payload
  const mathItems = risk.items.filter(i => i.kind === 'math' && i.math);
  assert.ok(mathItems.length >= 15, 'expected >= 15 math risks, got ' + mathItems.length);
  for (const mi of mathItems) {
    const hOld = Q.renderMathHtml(mi.math.old);
    const hNew = Q.renderMathHtml(mi.math.new);
    assert.ok(hOld.length > 0 && hNew.length > 0);
    assert.ok(!hOld.includes('\\begin') && !hNew.includes('\\begin'), 'aligned env leaked: ' + hOld);
  }

  // Meaning analysis: detects substantive flips across ALL sections (not blinded by $$ {#eq-id}!)
  assert.ok(mean.items.length >= 25, 'expected >= 25 meaning items across all sections, got ' + mean.items.length);
  const maxMeanLine = Math.max.apply(null, mean.items.map(i => i.anchor.line));
  assert.ok(maxMeanLine > sideLineCount * 0.8, 'meaning analysis stopped early at line ' + maxMeanLine + ' of ' + sideLineCount);
});

/* ------------------------------------------------------------------ */
/* 2. Pathological diff & engine performance hardening                 */
/* ------------------------------------------------------------------ */

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

test('WorddiffEngine stays fast and accurate on pathological diffs (scattered, huge hunk, moves, repetitive, completely different)', () => {
  const r = rng(2026);
  const vocab = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon'.split(' ');
  function mkLines(n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const ws = [];
      for (let w = 0; w < 10; w++) ws.push(vocab[Math.floor(r() * vocab.length)]);
      out.push(ws.join(' ') + ' line' + i);
    }
    return out;
  }

  // P1: 600 scattered edits in 2,000-line doc
  const p1a = mkLines(2000);
  const p1b = p1a.slice();
  for (let i = 0; i < 600; i++) p1b[i * 3] = p1b[i * 3] + ' edited';
  let t0 = performance.now();
  const r1 = E.compute({ base: p1a.join('\n'), sides: [p1b.join('\n')] });
  let ms = performance.now() - t0;
  checkCoverage(r1);
  assert.ok(ms < 250, 'P1 (600 scattered edits) took ' + ms.toFixed(1) + ' ms');

  // P2: 200x200 contiguous modified hunk (max pairLines DP cells = 40,000)
  const p2a = mkLines(200);
  const p2b = p2a.map((l, i) => l.replace('line' + i, 'modified' + i));
  t0 = performance.now();
  const r2 = E.compute({ base: p2a.join('\n'), sides: [p2b.join('\n')] });
  ms = performance.now() - t0;
  checkCoverage(r2);
  assert.ok(ms < 150, 'P2 (200x200 paired hunk) took ' + ms.toFixed(1) + ' ms');

  // P3: 300 pure-deleted + 300 pure-inserted blocks (detectMoves worst case)
  const p3a = [], p3b = [];
  for (let i = 0; i < 300; i++) {
    p3a.push('Stable anchor A ' + i);
    p3b.push('Stable anchor A ' + i);
    p3a.push('Deleted paragraph ' + i + ' discussing coastal stratigraphy and ceramic analysis in detail.');
    p3a.push('Stable anchor B ' + i);
    p3b.push('Stable anchor B ' + i);
    p3b.push('Inserted paragraph ' + i + ' describing upland radiocarbon dating and lithic assemblages clearly.');
  }
  t0 = performance.now();
  const r3 = E.compute({ base: p3a.join('\n'), sides: [p3b.join('\n')] });
  ms = performance.now() - t0;
  checkCoverage(r3);
  assert.ok(ms < 200, 'P3 (300x300 move-detection blocks) took ' + ms.toFixed(1) + ' ms');

  // P4: 2,000 completely different lines (myers fast lower-bound bailout, no trace memory spike)
  const p4a = Array.from({ length: 2000 }, (_, i) => 'old unique line ' + i).join('\n');
  const p4b = Array.from({ length: 2000 }, (_, i) => 'new unique line ' + i).join('\n');
  t0 = performance.now();
  const r4 = E.compute({ base: p4a, sides: [p4b] });
  ms = performance.now() - t0;
  checkCoverage(r4);
  assert.ok(ms < 150, 'P4 (2000 completely different lines) took ' + ms.toFixed(1) + ' ms');

  // P5: 2,000 repetitive lines with ~285 edits
  const p5a = Array.from({ length: 2000 }, (_, i) => (i % 5 === 0 ? 'unique anchor ' + i : 'repeated boilerplate line here'));
  const p5b = p5a.map((l, i) => (i % 7 === 0 ? l + ' changed' : l));
  t0 = performance.now();
  const r5 = E.compute({ base: p5a.join('\n'), sides: [p5b.join('\n')] });
  ms = performance.now() - t0;
  checkCoverage(r5);
  assert.ok(ms < 150, 'P5 (2000 repetitive lines) took ' + ms.toFixed(1) + ' ms');

  // P6: wordDiff with 300 alternating tiny equalities (linear semantic cleanup)
  const p6a = Array.from({ length: 300 }, (_, i) => 'a old' + i).join(' ');
  const p6b = Array.from({ length: 300 }, (_, i) => 'a new' + i).join(' ');
  t0 = performance.now();
  const wd = E.wordDiff(p6a, p6b);
  ms = performance.now() - t0;
  assert.ok(wd && wd.segs.length > 0);
  assert.ok(ms < 100, 'P6 (wordDiff 300 alternating tiny eqs) took ' + ms.toFixed(1) + ' ms');
});

/* ------------------------------------------------------------------ */
/* 3. renderMathHtml & WorddiffMeaning edge-case hardening             */
/* ------------------------------------------------------------------ */

test('renderMathHtml stays linear and never overflows stack on pathological nested or unclosed inputs', () => {
  const cases = [
    '{'.repeat(5000) + 'x' + '}'.repeat(5000),
    '{'.repeat(5000) + 'x',
    '\\sqrt['.repeat(12000),
    '\\frac{'.repeat(2000) + 'a',
    '\\hat{' + '\\mathrm{a}'.repeat(1500) + 'x}',
    '\\begin{aligned}' + 'a &= b \\\\\n'.repeat(500) + '\\end{aligned}'
  ];
  for (const tex of cases) {
    const t0 = performance.now();
    const html = Q.renderMathHtml(tex);
    const ms = performance.now() - t0;
    assert.strictEqual(typeof html, 'string');
    assert.ok(ms < 100, 'renderMathHtml took ' + ms.toFixed(1) + ' ms on pathological input');
  }
});

test('WorddiffMeaning.proseMask skips Quarto $$ {#eq-id}, align envs, 4-backtick fences, and avoids triple-backtick inline trap', () => {
  const base = [
    '\uFEFF---',
    'title: Old Title',
    '...',
    '',
    '$$',
    'y = \\beta_0 + \\beta_1 x',
    '$$ {#eq-main}',
    '',
    '\\begin{align}',
    'a &= b + c',
    '\\end{align}',
    '',
    '````markdown',
    '```{r}',
    'Rents did not rise.',
    '```',
    '````',
    '',
    '```inline``` Rents did not fall after the cap.',
    '',
    'Visible prose <!-- start comment',
    'Hidden prose did not change.',
    '-->',
    '',
    'Final claim did not hold.'
  ].join('\n');

  const side = base
    .replace('title: Old Title', 'title: New Title')
    .replace('y = \\beta_0 + \\beta_1 x', 'y = \\beta_0 - \\beta_1 x')
    .replace('a &= b + c', 'a &= b - c')
    .replace('Rents did not rise.', 'Rents did rise.')
    .replace('```inline``` Rents did not fall after the cap.', '```inline``` Rents did fall after the cap.')
    .replace('Hidden prose did not change.', 'Hidden prose did change.')
    .replace('Final claim did not hold.', 'Final claim did hold.');

  const res = E.compute({ base, sides: [side] });
  const out = M.analyse(res, 'quarto');

  // Only the two real prose lines (after ```inline``` and Final claim) should be flagged
  assert.strictEqual(out.items.length, 2, 'unexpected items: ' + JSON.stringify(out.items.map(i => i.b.text)));
  assert.ok(out.items.every(i => i.verdict === 'flip'));
  assert.ok(out.items[0].b.text.includes('Rents did fall'));
  assert.ok(out.items[1].b.text.includes('Final claim did hold'));

  // LaTeX proseMask skips verbatim and equation environments
  const texLines = [
    '\\begin{verbatim}',
    'Rents did not rise.',
    '\\end{verbatim}',
    '\\begin{equation}',
    'x = 1 + 2',
    '\\end{equation}',
    'Actual prose sentence.'
  ];
  const lmask = M.proseMask(texLines, 'latex');
  assert.strictEqual(lmask[1], null);
  assert.strictEqual(lmask[4], null);
  assert.ok(lmask[6] !== null);
});
