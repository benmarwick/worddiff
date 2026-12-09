'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../inst/htmlwidgets/lib/worddiff/worddiff-engine.js');
const R = require('../../inst/htmlwidgets/lib/worddiff/worddiff-risk.js');

test('citation risks check added/removed keys against .bib and ignore emails and code', () => {
  const base = [
    '---',
    'title: Study',
    'bibliography: refs.bib',
    '---',
    '',
    'Earlier work [@smith2020] studied this.',
    'Contact author@example.org or use `@notacite`.'
  ].join('\n');
  const side = [
    '---',
    'title: Study',
    'bibliography: refs.bib',
    '---',
    '',
    'Earlier work [@jones2021; @ghost2025] studied this.',
    'Contact author@example.org or use `@notacite`.'
  ].join('\n');
  const res = E.compute({ base, sides: [side] });
  const out = R.analyse(res, 'quarto', { keys: ['smith2020', 'jones2021'], files: ['refs.bib'] });
  const titles = out.items.map(i => [i.severity, i.title]);
  assert.ok(titles.some(([s, t]) => s === 'high' && t.includes('Missing citation') && t.includes('@ghost2025')), JSON.stringify(titles));
  assert.ok(titles.some(([s, t]) => s === 'warn' && t.includes('Citation added') && t.includes('@jones2021')), JSON.stringify(titles));
  assert.ok(titles.some(([s, t]) => s === 'warn' && t.includes('Citation removed') && t.includes('@smith2020')), JSON.stringify(titles));
  assert.ok(!out.items.some(i => i.title.includes('example') || i.title.includes('notacite')));
});

test('cross-reference risks flag broken refs and removed referenced labels', () => {
  const base = [
    '# Methods {#sec-methods}',
    '',
    'See @sec-methods and @fig-map.',
    '',
    '```{r}',
    '#| label: fig-map',
    'plot(1:10)',
    '```'
  ].join('\n');
  const side = [
    '# Methods {#sec-design}',
    '',
    'See @sec-methods, @fig-map and @tbl-missing.',
    '',
    '```{r}',
    '#| label: fig-map',
    'plot(1:10)',
    '```'
  ].join('\n');
  const res = E.compute({ base, sides: [side] });
  const out = R.analyse(res, 'quarto', null);
  assert.ok(out.items.some(i => i.kind === 'xref' && i.severity === 'high' && i.title.includes('Removed label still referenced') && i.title.includes('sec-methods')));
  assert.ok(out.items.some(i => i.kind === 'xref' && i.severity === 'high' && i.title.includes('Broken cross-reference') && i.title.includes('@tbl-missing')));
  assert.ok(!out.items.some(i => i.title.includes('fig-map')));
});

test('code chunk edits flag modified code and elevate execution options to high risk', () => {
  const base = [
    'Text before.',
    '',
    '```{r fit-model}',
    '#| eval: true',
    'fit <- lm(y ~ x, data = d)',
    '```',
    '',
    '```',
    'plain fenced block',
    '```'
  ].join('\n');
  const sideCode = [
    'Text before.',
    '',
    '```{r fit-model}',
    '#| eval: true',
    'fit <- lm(y ~ x + z, data = d)',
    '```',
    '',
    '```',
    'plain fenced block edited',
    '```'
  ].join('\n');
  const outCode = R.analyse(E.compute({ base, sides: [sideCode] }), 'quarto', null);
  assert.strictEqual(outCode.items.length, 1);
  assert.strictEqual(outCode.items[0].kind, 'chunk');
  assert.strictEqual(outCode.items[0].severity, 'warn');
  assert.ok(outCode.items[0].title.includes('r: fit-model'));

  const sideOpt = base.replace('#| eval: true', '#| eval: false');
  const outOpt = R.analyse(E.compute({ base, sides: [sideOpt] }), 'quarto', null);
  assert.strictEqual(outOpt.items.length, 1);
  assert.strictEqual(outOpt.items[0].severity, 'high');
  assert.ok(outOpt.items[0].title.includes('Chunk execution option changed'));
});

test('LaTeX citations and cross-references are checked; non-document files return empty', () => {
  const base = '\\section{Intro}\\label{sec:intro}\nSee \\ref{sec:intro} and \\cite{smith2020}.\n';
  const side = '\\section{Intro}\\label{sec:intro}\nSee \\ref{sec:missing} and \\cite{smith2020, fake2026}.\n';
  const out = R.analyse(E.compute({ base, sides: [side] }), 'latex', { keys: ['smith2020'], files: ['refs.bib'] });
  assert.ok(out.items.some(i => i.kind === 'citation' && i.severity === 'high' && i.title.includes('fake2026')));
  assert.ok(out.items.some(i => i.kind === 'xref' && i.severity === 'high' && i.title.includes('sec:missing')));

  const rOut = R.analyse(E.compute({ base: 'x <- 1\n', sides: ['x <- 2\n'] }), 'r', null);
  assert.strictEqual(rOut.items.length, 0);
});

test('inline executable code guard flags hardcoded replacements, removals, edits, and ignores plain code', () => {
  // 1. Replaced with hardcoded number -> high
  const baseHard = 'The mean temperature was `r round(mean(temp), 1)` degrees.\n';
  const sideHard = 'The mean temperature was 21.4 degrees.\n';
  const outHard = R.analyse(E.compute({ base: baseHard, sides: [sideHard] }), 'quarto', null);
  assert.ok(outHard.items.some(i =>
    i.kind === 'inline' &&
    i.severity === 'high' &&
    i.title === 'Inline code replaced with hardcoded value' &&
    i.detail.includes('`r round(mean(temp), 1)`')
  ), JSON.stringify(outHard.items));

  // 1b. Quarto `{python}` syntax replaced with percentage -> high
  const basePy = 'Coverage reached `{python} pct` in trials.\n';
  const sidePy = 'Coverage reached 95.5% in trials.\n';
  const outPy = R.analyse(E.compute({ base: basePy, sides: [sidePy] }), 'quarto', null);
  assert.ok(outPy.items.some(i =>
    i.kind === 'inline' &&
    i.severity === 'high' &&
    i.title === 'Inline code replaced with hardcoded value'
  ), JSON.stringify(outPy.items));

  // 2. Removed without introducing a literal number -> high
  const baseRem = 'We also computed `{julia} summary_label` for the group.\n';
  const sideRem = 'We also computed the group summary.\n';
  const outRem = R.analyse(E.compute({ base: baseRem, sides: [sideRem] }), 'markdown', null);
  assert.ok(outRem.items.some(i =>
    i.kind === 'inline' &&
    i.severity === 'high' &&
    i.title === 'Inline code expression removed' &&
    i.detail.includes('`{julia} summary_label`')
  ), JSON.stringify(outRem.items));

  // 3. Edited or added inline code -> warn
  const baseEdit = 'Sample size was `{r} nrow(df)` and status `{ojs} label`.\n';
  const sideEdit = 'Sample size was `{r} nrow(clean_df)` and status `{ojs} label`.\n';
  const outEdit = R.analyse(E.compute({ base: baseEdit, sides: [sideEdit] }), 'quarto', null);
  assert.ok(outEdit.items.some(i =>
    i.kind === 'inline' &&
    i.severity === 'warn' &&
    i.title === 'Inline code expression edited' &&
    i.detail.includes('`{r} nrow(clean_df)`')
  ), JSON.stringify(outEdit.items));
  assert.ok(!outEdit.items.some(i => i.severity === 'high'));

  // 4. Plain non-executable inline code changed to number -> no inline risk
  const outPlain = R.analyse(E.compute({
    base: 'Use `result` here.\n',
    sides: ['Use 42 here.\n']
  }), 'quarto', null);
  assert.ok(!outPlain.items.some(i => i.kind === 'inline'));
});

test('YAML front-matter diff flags execution/bibliography settings as high and metadata as warn', () => {
  const base = [
    '---',
    'title: Old Title',
    'author: Alice',
    'bibliography: refs.bib',
    'execute:',
    '  echo: false',
    '  eval: true',
    '  freeze: auto',
    'format:',
    '  html:',
    '    toc: true',
    '---',
    '',
    'Body text.'
  ].join('\n');

  // Metadata-only edit -> warn
  const sideMeta = base.replace('title: Old Title', 'title: New Title');
  const outMeta = R.analyse(E.compute({ base, sides: [sideMeta] }), 'quarto', null);
  assert.ok(outMeta.items.some(i =>
    i.kind === 'yaml' &&
    i.severity === 'warn' &&
    i.title.includes('YAML front matter changed') &&
    i.title.includes('title')
  ), JSON.stringify(outMeta.items));

  // Nested execute.eval edit -> high
  const sideExec = base.replace('  eval: true', '  eval: false');
  const outExec = R.analyse(E.compute({ base, sides: [sideExec] }), 'quarto', null);
  assert.ok(outExec.items.some(i =>
    i.kind === 'yaml' &&
    i.severity === 'high' &&
    i.title.includes('YAML execution/header setting changed') &&
    i.title.includes('execute.eval')
  ), JSON.stringify(outExec.items));

  // Bibliography / csl / filters edit -> high
  const sideBib = base.replace('bibliography: refs.bib', 'bibliography: other.bib\ncsl: nature.csl');
  const outBib = R.analyse(E.compute({ base, sides: [sideBib] }), 'markdown', null);
  assert.ok(outBib.items.some(i =>
    i.kind === 'yaml' &&
    i.severity === 'high' &&
    i.title.includes('bibliography')
  ), JSON.stringify(outBib.items));

  // Format option edit -> warn
  const sideFmt = base.replace('    toc: true', '    toc: false');
  const outFmt = R.analyse(E.compute({ base, sides: [sideFmt] }), 'quarto', null);
  assert.ok(outFmt.items.some(i =>
    i.kind === 'yaml' &&
    i.severity === 'warn' &&
    i.title.includes('format.html.toc')
  ), JSON.stringify(outFmt.items));
});

test('math and LaTeX equation detector distinguishes sign/relation flips from edits and ignores currency', () => {
  // 1. Inline math sign/relation flip -> high with math preview payload
  const outRel = R.analyse(E.compute({
    base: 'Significance requires $p < 0.05$.\n',
    sides: ['Significance requires $p \\geq 0.05$.\n']
  }), 'quarto', null);
  const relItem = outRel.items.find(i => i.kind === 'math');
  assert.ok(relItem, JSON.stringify(outRel.items));
  assert.strictEqual(relItem.severity, 'high');
  assert.strictEqual(relItem.title, 'Equation sign or relation changed');
  assert.deepStrictEqual(relItem.math, { old: 'p < 0.05', new: 'p \\geq 0.05' });

  // 2. Inline math non-operator edit -> warn
  const outEdit = R.analyse(E.compute({
    base: 'Model $y = \\alpha x$.\n',
    sides: ['Model $y = \\beta x$.\n']
  }), 'quarto', null);
  const editItem = outEdit.items.find(i => i.kind === 'math');
  assert.ok(editItem);
  assert.strictEqual(editItem.severity, 'warn');
  assert.strictEqual(editItem.title, 'Equation edited');
  assert.deepStrictEqual(editItem.math, { old: 'y = \\alpha x', new: 'y = \\beta x' });

  // 3. Multiline display math $$...$$ where only inner line changes (+ -> -)
  const baseDisp = '$$\ny = \\beta_0 + \\beta_1 x\n$$\n';
  const sideDisp = '$$\ny = \\beta_0 - \\beta_1 x\n$$\n';
  const outDisp = R.analyse(E.compute({ base: baseDisp, sides: [sideDisp] }), 'markdown', null);
  const dispItem = outDisp.items.find(i => i.kind === 'math');
  assert.ok(dispItem, JSON.stringify(outDisp.items));
  assert.strictEqual(dispItem.severity, 'high');
  assert.deepStrictEqual(dispItem.math, { old: 'y = \\beta_0 + \\beta_1 x', new: 'y = \\beta_0 - \\beta_1 x' });

  // 4. LaTeX \begin{equation} and \[...\]
  const baseTex = '\\begin{equation}\na = b + c\n\\end{equation}\n\\[ x = 1 \\]\n';
  const sideTex = '\\begin{equation}\na = b \\pm c\n\\end{equation}\n\\[ x = 2 \\]\n';
  const outTex = R.analyse(E.compute({ base: baseTex, sides: [sideTex] }), 'latex', null);
  const texMath = outTex.items.filter(i => i.kind === 'math');
  assert.strictEqual(texMath.length, 2, JSON.stringify(texMath));
  assert.strictEqual(texMath[0].severity, 'high');
  assert.deepStrictEqual(texMath[0].math, { old: 'a = b + c', new: 'a = b \\pm c' });
  assert.strictEqual(texMath[1].severity, 'warn');
  assert.deepStrictEqual(texMath[1].math, { old: 'x = 1', new: 'x = 2' });

  // 5. Currency values and escaped \$ do NOT trigger math risk
  const outCurr = R.analyse(E.compute({
    base: 'Tickets cost $50 to $100, or $50 - $60, with \\$x + y\\$.\n',
    sides: ['Tickets cost $60 to $120, or $70 - $80, with \\$x - y\\$.\n']
  }), 'quarto', null);
  assert.ok(!outCurr.items.some(i => i.kind === 'math'), JSON.stringify(outCurr.items));
});

test('Markdown pipe-table detector flags structure changes as high and cell edits with numeric counts as warn', () => {
  const base = [
    '| Site | Mean | SD |',
    '|------|------|----|',
    '| North | 10.2 | 1.4 |',
    '| South | 8.5 | 0.9 |'
  ].join('\n');

  // 1. Header edited -> high
  const sideHdr = base.replace('| Site | Mean | SD |', '| Location | Mean | SD |');
  const outHdr = R.analyse(E.compute({ base, sides: [sideHdr] }), 'quarto', null);
  assert.ok(outHdr.items.some(i =>
    i.kind === 'table' &&
    i.severity === 'high' &&
    i.title === 'Table structure changed'
  ), JSON.stringify(outHdr.items));

  // 2. Column count changed -> high
  const sideCol = base.replace('| North | 10.2 | 1.4 |', '| North | 10.2 | 1.4 | 50 |');
  const outCol = R.analyse(E.compute({ base, sides: [sideCol] }), 'quarto', null);
  assert.ok(outCol.items.some(i =>
    i.kind === 'table' &&
    i.severity === 'high' &&
    i.title === 'Table structure changed'
  ), JSON.stringify(outCol.items));

  // 3. Data cells edited (1 text + 1 numeric) -> warn
  const sideCells = base.replace('| North | 10.2 | 1.4 |', '| East | 11.8 | 1.4 |');
  const outCells = R.analyse(E.compute({ base, sides: [sideCells] }), 'quarto', null);
  assert.ok(outCells.items.some(i =>
    i.kind === 'table' &&
    i.severity === 'warn' &&
    i.title === 'Table cells edited (2 cells, 1 numeric)'
  ), JSON.stringify(outCells.items));

  // 4. Single non-numeric cell edited -> warn without numeric suffix
  const sideText = base.replace('| South | 8.5 | 0.9 |', '| West | 8.5 | 0.9 |');
  const outText = R.analyse(E.compute({ base, sides: [sideText] }), 'markdown', null);
  assert.ok(outText.items.some(i =>
    i.kind === 'table' &&
    i.severity === 'warn' &&
    i.title === 'Table cells edited (1 cell)'
  ), JSON.stringify(outText.items));

  // 5. Whitespace-only re-alignment -> no table risk
  const sidePad = base.replace('| North | 10.2 | 1.4 |', '|  North  |  10.2  |  1.4  |');
  const outPad = R.analyse(E.compute({ base, sides: [sidePad] }), 'quarto', null);
  assert.ok(!outPad.items.some(i => i.kind === 'table'));
});

test('figure detector flags missing images as high and path or caption edits as warn', () => {
  const base = '![Site map](figs/map_v1.png)\n';

  // 1. Missing image on disk -> high
  const sideMiss = '![Site map](figs/missing.png)\n';
  const outMiss = R.analyse(
    E.compute({ base, sides: [sideMiss] }),
    'quarto',
    null,
    { missingImages: ['figs/missing.png'] }
  );
  assert.ok(outMiss.items.some(i =>
    i.kind === 'figure' &&
    i.severity === 'high' &&
    i.title === 'Missing image file: figs/missing.png'
  ), JSON.stringify(outMiss.items));

  // 2. Image path changed (present on disk) -> warn
  const sidePath = '![Site map](figs/map_v2.png)\n';
  const outPath = R.analyse(E.compute({ base, sides: [sidePath] }), 'quarto', null, { missingImages: [] });
  assert.ok(outPath.items.some(i =>
    i.kind === 'figure' &&
    i.severity === 'warn' &&
    i.title === 'Figure image changed: figs/map_v2.png'
  ), JSON.stringify(outPath.items));

  // 3. Caption/alt text edited on same path -> warn
  const sideCap = '![Updated site map showing transects](figs/map_v1.png)\n';
  const outCap = R.analyse(E.compute({ base, sides: [sideCap] }), 'markdown', null);
  assert.ok(outCap.items.some(i =>
    i.kind === 'figure' &&
    i.severity === 'warn' &&
    i.title === 'Figure caption/alt text edited' &&
    i.detail === 'figs/map_v1.png'
  ), JSON.stringify(outCap.items));
});

test('footnotes, callouts, and Quarto shortcodes are flagged with expected severities', () => {
  // 1. Footnotes: undefined added ref and removed still-referenced def -> high
  const baseFn = [
    'Claim one[^1] and claim two.',
    '',
    '[^1]: First note.'
  ].join('\n');
  const sideFn = [
    'Claim one[^1] and claim two[^ghost].',
    '',
    'Removed note.'
  ].join('\n');
  const outFn = R.analyse(E.compute({ base: baseFn, sides: [sideFn] }), 'quarto', null);
  assert.ok(outFn.items.some(i =>
    i.kind === 'footnote' &&
    i.severity === 'high' &&
    i.title === 'Undefined footnote: [^ghost]'
  ), JSON.stringify(outFn.items));
  assert.ok(outFn.items.some(i =>
    i.kind === 'footnote' &&
    i.severity === 'high' &&
    i.title === 'Removed footnote still referenced: [^1]'
  ), JSON.stringify(outFn.items));

  // Valid footnote added alongside its definition -> no footnote risk
  const outFnOk = R.analyse(E.compute({
    base: 'Text.\n',
    sides: ['Text[^2].\n\n[^2]: Valid note.\n']
  }), 'quarto', null);
  assert.ok(!outFnOk.items.some(i => i.kind === 'footnote'), JSON.stringify(outFnOk.items));

  // 2. Callouts: type changed and added -> warn
  const outCallout = R.analyse(E.compute({
    base: '::: {.callout-note}\nDetails.\n:::\n',
    sides: ['::: {.callout-warning}\nDetails.\n:::\n']
  }), 'quarto', null);
  assert.ok(outCallout.items.some(i =>
    i.kind === 'callout' &&
    i.severity === 'warn' &&
    i.title.includes('Callout changed') &&
    i.title.includes('note') &&
    i.title.includes('warning')
  ), JSON.stringify(outCallout.items));

  const outCalloutAdd = R.analyse(E.compute({
    base: 'Plain text.\n',
    sides: ['Plain text.\n::: {.callout-important}\nWatch out.\n:::\n']
  }), 'quarto', null);
  assert.ok(outCalloutAdd.items.some(i =>
    i.kind === 'callout' &&
    i.severity === 'warn' &&
    i.title.includes('Callout changed') &&
    i.title.includes('important')
  ), JSON.stringify(outCalloutAdd.items));

  // 3. Shortcodes: include/embed -> high, others -> warn
  const baseSC = [
    '{{< include _methods_v1.qmd >}}',
    '',
    '{{< video https://example.com/v1 >}}',
    '',
    'Unchanged {{< meta title >}} line.'
  ].join('\n');
  const sideSC = [
    '{{< include _methods_v2.qmd >}}',
    '',
    '{{< video https://example.com/v2 >}}',
    '',
    'Edited prose with {{< meta title >}} line.'
  ].join('\n');
  const outSC = R.analyse(E.compute({ base: baseSC, sides: [sideSC] }), 'quarto', null);
  assert.ok(outSC.items.some(i =>
    i.kind === 'shortcode' &&
    i.severity === 'high' &&
    i.title === 'Shortcode changed: {{< include >}}'
  ), JSON.stringify(outSC.items));
  assert.ok(outSC.items.some(i =>
    i.kind === 'shortcode' &&
    i.severity === 'warn' &&
    i.title === 'Shortcode edited: {{< video >}}'
  ), JSON.stringify(outSC.items));
  assert.ok(!outSC.items.some(i => i.title.includes('meta')), JSON.stringify(outSC.items));

  // Embed shortcode -> high
  const outEmbed = R.analyse(E.compute({
    base: 'Results below.\n',
    sides: ['Results below.\n{{< embed analysis.ipynb#fig-main >}}\n']
  }), 'quarto', null);
  assert.ok(outEmbed.items.some(i =>
    i.kind === 'shortcode' &&
    i.severity === 'high' &&
    i.title === 'Shortcode changed: {{< embed >}}'
  ), JSON.stringify(outEmbed.items));
});

test('figure risk items attach inline preview metadata from assets.previews', () => {
  const imgA = 'data:image/png;base64,AAAA';
  const imgB = 'data:image/png;base64,BBBB';

  // 1. Path changed between versions: oldSrc from old path, newSrc from new path
  const outPath = R.analyse(
    E.compute({ base: '![Map](figs/map_v1.png)\n', sides: ['![Map](figs/map_v2.png)\n'] }),
    'quarto',
    null,
    {
      previews: {
        'figs/map_v1.png': { base: imgA, baseBytes: 100 },
        'figs/map_v2.png': { compare: imgB, compareBytes: 200 }
      }
    }
  );
  const f1 = outPath.items.find(i => i.kind === 'figure');
  assert.ok(f1 && f1.figure, JSON.stringify(outPath.items));
  assert.strictEqual(f1.figure.oldPath, 'figs/map_v1.png');
  assert.strictEqual(f1.figure.newPath, 'figs/map_v2.png');
  assert.strictEqual(f1.figure.oldSrc, imgA);
  assert.strictEqual(f1.figure.newSrc, imgB);
  assert.strictEqual(f1.figure.oldBytes, 100);
  assert.strictEqual(f1.figure.newBytes, 200);

  // 2. Caption edited on same path with ./ normalization
  const outCap = R.analyse(
    E.compute({ base: '![Old cap](./figs/plot.png)\n', sides: ['![New cap](./figs/plot.png)\n'] }),
    'quarto',
    null,
    {
      previews: {
        'figs/plot.png': { base: imgA, baseBytes: 120, compare: imgB, compareBytes: 150 }
      }
    }
  );
  const f2 = outCap.items.find(i => i.kind === 'figure');
  assert.ok(f2 && f2.figure, JSON.stringify(outCap.items));
  assert.strictEqual(f2.figure.oldSrc, imgA);
  assert.strictEqual(f2.figure.newSrc, imgB);

  // 3. Attribute edited on same path whose image bytes changed -> Figure image updated
  const outAttr = R.analyse(
    E.compute({ base: '![Plot](figs/plot.png){width=50%}\n', sides: ['![Plot](figs/plot.png){width=80%}\n'] }),
    'quarto',
    null,
    {
      previews: {
        'figs/plot.png': { base: imgA, baseBytes: 120, compare: imgB, compareBytes: 150 }
      }
    }
  );
  const f3 = outAttr.items.find(i => i.kind === 'figure' && i.title.includes('Figure image updated'));
  assert.ok(f3 && f3.figure && f3.figure.oldSrc === imgA && f3.figure.newSrc === imgB, JSON.stringify(outAttr.items));

  // 4. Missing new image still attaches old preview if base figure existed
  const outMiss = R.analyse(
    E.compute({ base: '![Map](figs/map_v1.png)\n', sides: ['![Map](figs/gone.png)\n'] }),
    'quarto',
    null,
    {
      missingImages: ['figs/gone.png'],
      previews: {
        'figs/map_v1.png': { base: imgA, baseBytes: 100 }
      }
    }
  );
  const f4 = outMiss.items.find(i => i.kind === 'figure' && i.severity === 'high');
  assert.ok(f4 && f4.figure && f4.figure.oldSrc === imgA && f4.figure.newSrc === null, JSON.stringify(outMiss.items));
});

test('edge-case hardening: YAML block scalars, inline triple backticks, HTML comments, math pipes, currency suffixes, stray $$, multline', () => {
  // 1. YAML block scalar containing `eval:` is NOT a critical execution key
  const yamlBase = [
    '---',
    'title: Study',
    'abstract: |',
    '  eval: old qualitative note',
    '---',
    'Body.'
  ].join('\n');
  const yamlSide = yamlBase.replace('old qualitative note', 'new qualitative note');
  const outYaml = R.analyse(E.compute({ base: yamlBase, sides: [yamlSide] }), 'quarto', null);
  const yItem = outYaml.items.find(i => i.kind === 'yaml');
  assert.ok(yItem, JSON.stringify(outYaml.items));
  assert.strictEqual(yItem.severity, 'warn');
  assert.ok(yItem.title.includes('abstract') && !yItem.title.includes('eval'), yItem.title);

  // 2. Triple-backtick inline code at line start does not swallow rest of doc
  const tickBase = '```inline``` text with @smith2020.\nSecond line.\n';
  const tickSide = '```inline``` text with @ghost2026.\nSecond line.\n';
  const outTick = R.analyse(E.compute({ base: tickBase, sides: [tickSide] }), 'quarto', { keys: ['smith2020'], files: ['refs.bib'] });
  assert.ok(outTick.items.some(i => i.kind === 'citation' && i.severity === 'high' && i.title.includes('@ghost2026')), JSON.stringify(outTick.items));

  // 3. HTML comments (single-line and multi-line) do not trigger false HIGH risks
  const commBase = 'Intro.\n<!-- old comment -->\n';
  const commSide = [
    'Intro.',
    '<!-- @ghost2026 ![img](missing.png) -->',
    '<!--',
    '  @ghost2027 ![img2](missing2.png)',
    '-->'
  ].join('\n');
  const outComm = R.analyse(
    E.compute({ base: commBase, sides: [commSide] }),
    'quarto',
    { keys: ['smith2020'], files: ['refs.bib'] },
    { missingImages: ['missing.png', 'missing2.png'] }
  );
  assert.strictEqual(outComm.items.length, 0, JSON.stringify(outComm.items));

  // 4. Pipes inside multiline display math do not trigger table risk
  const mathPipeBase = '$$\n|x + y| = |z|\n$$\n';
  const mathPipeSide = '$$\n|x - y| = |z|\n$$\n';
  const outMathPipe = R.analyse(E.compute({ base: mathPipeBase, sides: [mathPipeSide] }), 'quarto', null);
  assert.ok(outMathPipe.items.some(i => i.kind === 'math' && i.severity === 'high'), JSON.stringify(outMathPipe.items));
  assert.ok(!outMathPipe.items.some(i => i.kind === 'table'), JSON.stringify(outMathPipe.items));

  // 5. Currency suffixes ($50M to $75M, $10K) do not trigger math risk
  const outCurrSuffix = R.analyse(E.compute({
    base: 'Funding grew from $50M to $75M (and $10K grants).\n',
    sides: ['Funding grew from $60M to $90M (and $12K grants).\n']
  }), 'quarto', null);
  assert.ok(!outCurrSuffix.items.some(i => i.kind === 'math'), JSON.stringify(outCurrSuffix.items));

  // 6. Stray unclosed $$ before inline $a + b$ does not suppress math detection
  const outStray = R.analyse(E.compute({
    base: 'Note $$ and inline $a + b$.\n',
    sides: ['Note $$ and inline $a - b$.\n']
  }), 'quarto', null);
  assert.ok(outStray.items.some(i => i.kind === 'math' && i.severity === 'high'), JSON.stringify(outStray.items));

  // 7. \begin{multline} environment is detected
  const outMult = R.analyse(E.compute({
    base: '\\begin{multline}\nx = a + b\n\\end{multline}\n',
    sides: ['\\begin{multline}\nx = a - b\n\\end{multline}\n']
  }), 'latex', null);
  assert.ok(outMult.items.some(i => i.kind === 'math' && i.severity === 'high'), JSON.stringify(outMult.items));
});
