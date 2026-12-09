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
