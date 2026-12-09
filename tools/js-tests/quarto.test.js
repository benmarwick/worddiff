'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../inst/htmlwidgets/lib/worddiff/worddiff-engine.js');
const R = require('../../inst/htmlwidgets/lib/worddiff/worddiff-risk.js');
const Q = require('../../inst/htmlwidgets/lib/worddiff/worddiff-quarto.js');

/* ------------------------------------------------------------------ */
/* proseWordCount                                                      */
/* ------------------------------------------------------------------ */

test('proseWordCount returns null for non-prose languages and counts plain text', () => {
  for (const lang of ['r', 'yaml', 'bibtex', 'js', 'python', 'bash', 'sql', '', null, undefined]) {
    assert.strictEqual(Q.proseWordCount(['hello world'], lang), null, 'expected null for ' + lang);
  }
  assert.strictEqual(Q.proseWordCount([], 'text'), 0);
  assert.strictEqual(
    Q.proseWordCount(["Don't miss the author\u2019s well-known caf\u00e9 study."], 'text'),
    7
  );
});

test('proseWordCount for quarto/markdown skips YAML, fences, comments, divs, attrs, inline code, link URLs, and HTML tags', () => {
  const lines = [
    '---',
    'title: "Should Not Be Counted At All"',
    'author: Jane Doe',
    '---',
    '',
    '# Main Title {#sec-main .unnumbered}',
    '',
    '::: {.callout-note}',
    'Read [this paper](https://example.com/path/to/paper-2026) and <strong>important</strong> notes.',
    ':::',
    '',
    '{#standalone-id .figure-class width=80%}',
    '',
    'Inline `x <- mean(y + 1)` and ``a ` b`` are skipped, while words remain.',
    '<!-- single line comment words ignored -->',
    'Before <!-- start multiline',
    'hidden words inside comment',
    'end multiline --> after.',
    'Keep `<!--` inside backticks safe.',
    '',
    '```{r fit-model}',
    '#| label: fig-plot',
    'fit <- lm(y ~ x, data = df)',
    'summary(fit)',
    '```',
    '',
    '~~~python',
    'def ignored_function():',
    '    return 42',
    '~~~',
    '',
    'Final sentence.'
  ];

  // Expected prose words:
  // "# Main Title {#sec-main .unnumbered}" -> Main, Title (2)
  // "Read [this paper](...) and <strong>important</strong> notes." -> Read, this, paper, and, important, notes (6)
  // "Inline `...` and ``...`` are skipped, while words remain." -> Inline, and, are, skipped, while, words, remain (7)
  // "Before <!-- ... --> after." -> Before, after (2)
  // "Keep `<!--` inside backticks safe." -> Keep, inside, backticks, safe (4)
  // "Final sentence." -> Final, sentence (2)
  // Total = 2 + 6 + 7 + 2 + 4 + 2 = 23
  assert.strictEqual(Q.proseWordCount(lines, 'quarto'), 23);
  assert.strictEqual(Q.proseWordCount(lines, 'markdown'), 23);

  // YAML closing with ...
  const dotYaml = [
    '---',
    'title: Ignored Header',
    '...',
    'Three prose words.'
  ];
  assert.strictEqual(Q.proseWordCount(dotYaml, 'quarto'), 3);
});

test('proseWordCount for latex skips comments, verbatim environments, and non-prose commands while counting prose arguments', () => {
  const lines = [
    '\\documentclass[12pt]{article}',
    '\\usepackage{amsmath}',
    '% Whole line comment should be ignored',
    '\\begin{document}',
    '\\section[Short]{Introduction and Background}\\label{sec:intro}',
    'We found 50\\% improvement \\cite[p.~12]{smith2020, jones2021}. % trailing comment',
    'See \\ref{fig:one} and \\href{https://example.org/data}{our dataset}.',
    '\\begin{verbatim}',
    'raw verbatim words not counted',
    '\\end{verbatim}',
    '\\begin{lstlisting}',
    'int x = 10; // not counted',
    '\\end{lstlisting}',
    '\\begin{minted}{python}',
    'print("not counted")',
    '\\end{minted}',
    '\\begin{figure}[htbp]',
    '\\includegraphics[width=0.5\\textwidth]{plot.pdf}',
    '\\caption{Mean response across groups.}',
    '\\label{fig:one}',
    '\\end{figure}',
    '\\end{document}'
  ];

  // Expected prose words:
  // "Introduction and Background" -> 3
  // "We found 50 improvement" -> 4
  // "See and our dataset" -> 4
  // "Mean response across groups" -> 4
  // Total = 15
  assert.strictEqual(Q.proseWordCount(lines, 'latex'), 15);
});

/* ------------------------------------------------------------------ */
/* extractSections                                                     */
/* ------------------------------------------------------------------ */

test('extractSections returns empty for non-document languages and headingless docs', () => {
  const rRes = E.compute({ base: '# R comment\nx <- 1\n', sides: ['# R comment\nx <- 2\n'] });
  assert.deepStrictEqual(Q.extractSections(rRes, 'r', null), { sections: [], hasOutline: false });

  const noHead = E.compute({ base: 'Just prose.\n', sides: ['Updated prose.\n'] });
  assert.deepStrictEqual(Q.extractSections(noHead, 'quarto', null), { sections: [], hasOutline: false });
});

test('extractSections strips heading attributes/hashes, ignores YAML/fences, and maps changes, cosmetics, deletions, and risks', () => {
  const base = [
    '---',
    'title: Old Study',
    '# yaml comment not a heading',
    '---',
    '',
    '# Introduction {#sec-intro .unnumbered}',
    '',
    'Intro line one.',
    'Keep this line unchanged.',
    'Line to be deleted before methods.',
    '',
    '## Methods ##',
    '',
    'We follow @smith2020.',
    '',
    '```{r}',
    '# R comment inside fence is not a heading',
    'x <- 1',
    '```',
    '',
    '### Discussion {#sec-disc}',
    '',
    'Unchanged conclusion.'
  ].join('\n');

  const side = [
    '---',
    'title: New Study',
    '# yaml comment not a heading',
    '---',
    '',
    '# Introduction {#sec-intro .unnumbered}',
    '',
    'Intro   line   one.',
    'Keep this line unchanged.',
    '',
    '## Methods ##',
    '',
    'We follow @smith2020 and @ghost2026.',
    '',
    '```{r}',
    '# R comment inside fence is not a heading',
    'x <- 2',
    '```',
    '',
    '### Discussion {#sec-disc}',
    '',
    'Unchanged conclusion.'
  ].join('\n');

  const res = E.compute({ base, sides: [side] });
  const risk = R.analyse(res, 'quarto', { keys: ['smith2020'], files: ['refs.bib'] });
  const out = Q.extractSections(res, 'quarto', risk);

  assert.strictEqual(out.hasOutline, true);
  assert.deepStrictEqual(
    out.sections.map(s => [s.level, s.title]),
    [
      [1, 'Header / Preamble'],
      [1, 'Introduction'],
      [2, 'Methods'],
      [3, 'Discussion']
    ]
  );

  const [pre, intro, methods, disc] = out.sections;

  // Preamble has the YAML title edit
  assert.strictEqual(pre.line, 1);
  assert.strictEqual(pre.row, 0);
  assert.strictEqual(pre.changes, 1);
  assert.strictEqual(pre.totalChanges, 1);
  assert.strictEqual(pre.firstBlock, 0);
  assert.strictEqual(pre.highRisks, 0);
  assert.strictEqual(pre.risks, risk.items.filter(i => i.block === 0).length);

  // Introduction has 1 cosmetic whitespace block + 1 substantive pure deletion
  assert.strictEqual(intro.line, 6);
  assert.strictEqual(intro.changes, 1);
  assert.strictEqual(intro.totalChanges, 2);
  assert.strictEqual(intro.firstBlock, 2); // skips cosmetic block 1 to first substantive block 2

  // Methods has missing citation (@ghost2026 -> high risk) + edited R code chunk (warn risk)
  assert.strictEqual(methods.changes, 2);
  assert.strictEqual(methods.totalChanges, 2);
  assert.strictEqual(methods.highRisks, 1);
  assert.strictEqual(methods.risks, 2);

  // Discussion is untouched
  assert.strictEqual(disc.changes, 0);
  assert.strictEqual(disc.totalChanges, 0);
  assert.strictEqual(disc.firstBlock, -1);
  assert.strictEqual(disc.highRisks, 0);
  assert.strictEqual(disc.risks, 0);
});

test('extractSections omits synthetic preamble when no changes occur before first heading and handles hasOutline edge cases', () => {
  const unchangedSingle = [
    '---',
    'title: Same',
    '---',
    '',
    '# Only Section',
    'Body text.'
  ].join('\n');

  const resUnchanged = E.compute({ base: unchangedSingle, sides: [unchangedSingle] });
  const outUnchanged = Q.extractSections(resUnchanged, 'quarto', null);
  assert.strictEqual(outUnchanged.sections.length, 1);
  assert.strictEqual(outUnchanged.sections[0].title, 'Only Section');
  assert.strictEqual(outUnchanged.hasOutline, false);

  const changedSingle = unchangedSingle.replace('Body text.', 'Changed body text.');
  const resChanged = E.compute({ base: unchangedSingle, sides: [changedSingle] });
  const outChanged = Q.extractSections(resChanged, 'quarto', null);
  assert.strictEqual(outChanged.sections.length, 1);
  assert.strictEqual(outChanged.sections[0].title, 'Only Section');
  assert.strictEqual(outChanged.sections[0].changes, 1);
  assert.strictEqual(outChanged.hasOutline, true);

  // Pure deletion before a heading should stay in the preceding section
  const baseDel = ['# First', 'keep', 'remove me', '# Second', 'body'].join('\n');
  const sideDel = ['# First', 'keep', '# Second', 'body'].join('\n');
  const resDel = E.compute({ base: baseDel, sides: [sideDel] });
  const outDel = Q.extractSections(resDel, 'markdown', null);
  assert.strictEqual(outDel.sections.length, 2);
  assert.strictEqual(outDel.sections[0].changes, 1);
  assert.strictEqual(outDel.sections[1].changes, 0);
});

test('extractSections falls back to base lines when side 1 is absent (deleted file)', () => {
  const base = ['# Alpha', 'text a', '# Beta', 'text b'].join('\n');
  const res = E.compute({ base, sides: [null] });
  assert.strictEqual(res.absent[1], true);
  const out = Q.extractSections(res, 'markdown', null);
  assert.strictEqual(out.hasOutline, true);
  assert.deepStrictEqual(out.sections.map(s => s.title), ['Alpha', 'Beta']);
});

test('extractSections handles LaTeX headings, optional args, comments, verbatim, and risk mapping', () => {
  const base = [
    '\\section{Introduction}\\label{sec:intro}',
    'Initial sentence.',
    '% \\section{Commented Heading}',
    '\\begin{verbatim}',
    '\\section{Verbatim Heading}',
    '\\end{verbatim}',
    '\\subsection[Short]{Detailed Methods}',
    'See \\ref{sec:intro} and \\cite{smith2020}.',
    '\\subsubsection*{Nested \\textbf{Results}}',
    'No changes here.'
  ].join('\n');

  const side = base.replace(
    'See \\ref{sec:intro} and \\cite{smith2020}.',
    'See \\ref{sec:missing} and \\cite{smith2020, ghost2026}.'
  );

  const res = E.compute({ base, sides: [side] });
  const risk = R.analyse(res, 'latex', { keys: ['smith2020'], files: ['refs.bib'] });
  const out = Q.extractSections(res, 'latex', risk);

  assert.strictEqual(out.hasOutline, true);
  assert.deepStrictEqual(
    out.sections.map(s => [s.level, s.title]),
    [
      [1, 'Introduction'],
      [2, 'Detailed Methods'],
      [3, 'Nested \\textbf{Results}']
    ]
  );

  assert.strictEqual(out.sections[0].changes, 0);
  assert.strictEqual(out.sections[1].changes, 1);
  assert.strictEqual(out.sections[1].highRisks, 2); // missing citation + broken ref
  assert.strictEqual(out.sections[1].risks, 2);
  assert.strictEqual(out.sections[2].changes, 0);
});

/* ------------------------------------------------------------------ */
/* renderMathHtml                                                      */
/* ------------------------------------------------------------------ */

test('renderMathHtml strips delimiters and renders fractions, roots, text, bold, accents, and scripts', () => {
  assert.strictEqual(Q.renderMathHtml(''), '');
  assert.strictEqual(Q.renderMathHtml(null), '');

  // Delimiter stripping
  assert.strictEqual(Q.renderMathHtml('$x^2$'), 'x<sup>2</sup>');
  assert.strictEqual(Q.renderMathHtml('$$x_i^2$$'), 'x<sub>i</sub><sup>2</sup>');
  assert.strictEqual(Q.renderMathHtml('\\[a + b\\]'), 'a + b');
  assert.strictEqual(
    Q.renderMathHtml('\\begin{equation}\nE = mc^2\n\\end{equation}'),
    'E = mc<sup>2</sup>'
  );

  // Simple and nested fractions
  assert.strictEqual(
    Q.renderMathHtml('\\frac{a}{b}'),
    '<span class="wd-mfrac"><span class="wd-mnum">a</span><span class="wd-mden">b</span></span>'
  );
  assert.strictEqual(
    Q.renderMathHtml('\\frac{1 + \\frac{x}{y}}{\\sqrt{x^2 + 1}}'),
    '<span class="wd-mfrac"><span class="wd-mnum">1 + <span class="wd-mfrac"><span class="wd-mnum">x</span><span class="wd-mden">y</span></span></span><span class="wd-mden"><span class="wd-msqrt">\u221a<span class="wd-mrad">x<sup>2</sup> + 1</span></span></span></span>'
  );

  // Text, mathrm, operatorname, mathbf, boldsymbol
  assert.strictEqual(Q.renderMathHtml('\\text{if } x > 0'), '<span class="wd-mtext">if </span> x &gt; 0');
  assert.strictEqual(Q.renderMathHtml('\\mathrm{d}x'), '<span class="wd-mtext">d</span>x');
  assert.strictEqual(Q.renderMathHtml('\\operatorname{arg\\,max}'), '<span class="wd-mtext">arg max</span>');
  assert.strictEqual(Q.renderMathHtml('\\mathbf{X} + \\boldsymbol{\\beta}'), '<b>X</b> + <b>\u03b2</b>');

  // Combining diacritics
  assert.strictEqual(Q.renderMathHtml('\\hat{y}'), 'y\u0302');
  assert.strictEqual(Q.renderMathHtml('\\bar{x}'), 'x\u0304');
  assert.strictEqual(Q.renderMathHtml('\\tilde{z}'), 'z\u0303');
  assert.strictEqual(Q.renderMathHtml('\\vec{v}'), 'v\u20d7');
  assert.strictEqual(Q.renderMathHtml('\\hat{\\beta}_0'), '\u03b2\u0302<sub>0</sub>');

  // Cleanup of \left, \right, spacing commands, and bare braces
  assert.strictEqual(
    Q.renderMathHtml('\\left( {a \\, b \\; c \\! d \\quad e} \\right)'),
    '( a b c d e )'
  );
  assert.strictEqual(Q.renderMathHtml('\\left. x \\right|_0^1'), 'x |<sub>0</sub><sup>1</sup>');
});

test('renderMathHtml converts Greek letters and common operators/relations', () => {
  const greek = Q.renderMathHtml(
    '\\alpha \\beta \\gamma \\delta \\epsilon \\zeta \\eta \\theta \\iota \\kappa \\lambda \\mu \\nu \\xi \\pi \\rho \\sigma \\tau \\upsilon \\phi \\chi \\psi \\omega ' +
    '\\Gamma \\Delta \\Theta \\Lambda \\Xi \\Pi \\Sigma \\Phi \\Psi \\Omega'
  );
  for (const ch of [
    '\u03b1', '\u03b2', '\u03b3', '\u03b4', '\u03b5', '\u03b6', '\u03b7', '\u03b8',
    '\u03b9', '\u03ba', '\u03bb', '\u03bc', '\u03bd', '\u03be', '\u03c0', '\u03c1',
    '\u03c3', '\u03c4', '\u03c5', '\u03c6', '\u03c7', '\u03c8', '\u03c9',
    '\u0393', '\u0394', '\u0398', '\u039b', '\u039e', '\u03a0', '\u03a3', '\u03a6', '\u03a8', '\u03a9'
  ]) {
    assert.ok(greek.includes(ch), 'missing Greek char ' + ch.codePointAt(0).toString(16));
  }

  const ops = Q.renderMathHtml(
    '\\sum \\prod \\int \\pm \\mp \\times \\cdot \\div \\le \\leq \\ge \\geq \\ne \\neq ' +
    '\\approx \\sim \\equiv \\propto \\in \\notin \\subset \\subseteq \\cup \\cap ' +
    '\\to \\rightarrow \\leftarrow \\Rightarrow \\infty \\partial \\nabla ' +
    '\\ldots \\dots \\cdots \\forall \\exists \\emptyset'
  );
  for (const ch of [
    '\u2211', '\u220f', '\u222b', '\u00b1', '\u2213', '\u00d7', '\u22c5', '\u00f7',
    '\u2264', '\u2265', '\u2260', '\u2248', '\u223c', '\u2261', '\u221d',
    '\u2208', '\u2209', '\u2282', '\u2286', '\u222a', '\u2229',
    '\u2192', '\u2190', '\u21d2', '\u221e', '\u2202', '\u2207',
    '\u2026', '\u22ef', '\u2200', '\u2203', '\u2205'
  ]) {
    assert.ok(ops.includes(ch), 'missing operator char ' + ch.codePointAt(0).toString(16));
  }
});

test('renderMathHtml is XSS-safe and resilient to malformed inputs', () => {
  const payload = '\\frac{<script>alert("xss")</script>}{<img src=x onerror=alert(1)>} + \\text{" onmouseover="evil()} + x^{a < b & c > d}';
  const html = Q.renderMathHtml(payload);

  assert.ok(!html.includes('<script'), 'must escape <script>: ' + html);
  assert.ok(!html.includes('<img'), 'must escape <img>: ' + html);
  assert.ok(!html.includes('" onmouseover="'), 'must escape double quotes: ' + html);
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&quot; onmouseover=&quot;evil()'));
  assert.ok(html.includes('a &lt; b &amp; c &gt; d'));

  // Malformed / unbalanced braces & deeply nested input do not throw
  assert.doesNotThrow(() => Q.renderMathHtml('{{{a + b'));
  assert.doesNotThrow(() => Q.renderMathHtml('a + b}}}'));
  assert.doesNotThrow(() => Q.renderMathHtml('x^'));
  assert.doesNotThrow(() => Q.renderMathHtml('\\frac{1}'));
  assert.doesNotThrow(() => Q.renderMathHtml('{'.repeat(100) + 'x' + '}'.repeat(100)));
});
