// Run with: node --test tools/js-tests/
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../inst/htmlwidgets/lib/worddiff/worddiff-engine.js');
const M = require('../../inst/htmlwidgets/lib/worddiff/worddiff-meaning.js');

const v = (a, b) => M.rules(a, b).verdict;
const kinds = (a, b) => M.rules(a, b).flags.map(f => f.kind).sort();

test('negation flips are caught, and "not only" is not a negation', () => {
  assert.strictEqual(v('Rent caps did not reduce turnover.', 'Rent caps did reduce turnover.'), 'flip');
  assert.strictEqual(v('The site was occupied.', "The site wasn't occupied."), 'flip');
  assert.strictEqual(v('We found evidence of trade.', 'We found no evidence of trade.'), 'flip');
  assert.strictEqual(v('Not only pottery but also beads.', 'Pottery and beads.'), null);
  // a negation removed in a wholly reworded sentence is "changed", not a flip
  assert.strictEqual(v('Turnover did not rise after the policy.', 'Turnover stayed flat once the policy began.'), 'changed');
});

test('opposite words flip, and cancel against a negation', () => {
  assert.strictEqual(v('Rents increased after 2010.', 'Rents decreased after 2010.'), 'flip');
  assert.strictEqual(v('Scores were higher in the treated group.', 'Scores were lower in the treated group.'), 'flip');
  assert.strictEqual(v('higher in A and lower in B', 'lower in A and higher in B'), 'flip');
  assert.strictEqual(v('Turnover did not decrease.', 'Turnover increased.'), 'changed');
  const r = M.rules('Rents increased sharply.', 'Rents decreased sharply.');
  assert.deepStrictEqual(r.flags[0].a, [[6, 15]]);
  assert.deepStrictEqual(r.flags[0].b, [[6, 15]]);
});

test('hedges, boosters, causal language and scope', () => {
  assert.strictEqual(v('These results may indicate a link.', 'These results indicate a link.'), 'stronger');
  assert.strictEqual(v('The data suggest a decline.', 'The data show a decline.'), 'stronger');
  assert.strictEqual(v('The data show a decline.', 'The data may show a decline.'), 'weaker');
  assert.strictEqual(v('Income is associated with turnout.', 'Income causes turnout.'), 'stronger');
  assert.strictEqual(v('Income leads to higher turnout.', 'Income is linked to higher turnout.'), 'weaker');
  assert.strictEqual(v('Some sites were abandoned.', 'All sites were abandoned.'), 'stronger');
  assert.strictEqual(v('Sites were abandoned.', 'All sites were abandoned.'), 'stronger');
  assert.strictEqual(v('Most sites were abandoned.', 'A few sites were abandoned.'), 'weaker');
  // the month is not a hedge
  assert.strictEqual(v('Fieldwork began in May.', 'Fieldwork began in June.'), null);
});

test('numbers and comparison signs', () => {
  assert.strictEqual(v('The effect was 0.32 (p < .05).', 'The effect was 0.23 (p < .05).'), 'numbers');
  assert.strictEqual(v('The effect was small (p < .05).', 'The effect was small (p > .05).'), 'flip');
  assert.strictEqual(v('We dug 1,200 pits.', 'We dug 1200 pits.'), null);
  assert.strictEqual(v('We dug three pits.', 'We dug four pits.'), 'numbers');
  assert.strictEqual(v('Dates span 10-20 ka.', 'Dates span 10-20 ka.'), null);
  assert.strictEqual(v('A change of -0.3.', 'A change of 0.3.'), 'numbers');
  assert.strictEqual(v('Text $p \\leq 0.01$ here.', 'Text $p \\geq 0.01$ here.'), 'flip');
});

test('citations, links and code are ignored by the rules', () => {
  assert.strictEqual(v('As shown [@smith2019; @jones2020].', 'As shown [@smith2021].'), null);
  assert.strictEqual(v('See [the report](https://x.org/not-final).', 'See [the report](https://x.org/final).'), null);
  assert.strictEqual(v('Run `not_run()` first.', 'Run `run()` first.'), null);
});

test('clean() strips markup for the model', () => {
  assert.strictEqual(M.clean('Rents **rose** [@smith2019], see @fig-rent and [this](http://a.b).'), 'Rents rose, see and this.');
  assert.strictEqual(M.clean('\\emph{Rents} rose \\citep{smith}.'), 'Rents rose.');
});

test('sentence splitting respects abbreviations and initials', () => {
  const t = 'Smith et al. (2019) found it. J. Smith disagreed, e.g. on dates. Then 3 sites closed.';
  const parts = M.splitSentences(t).map(r => t.slice(r[0], r[1]));
  assert.deepStrictEqual(parts, ['Smith et al. (2019) found it.', 'J. Smith disagreed, e.g. on dates.', 'Then 3 sites closed.']);
});

test('prose masks skip front matter, chunks, options and comments', () => {
  const lines = ['---', 'title: x', '---', '', '# Intro {#sec-intro}', '', 'Text here.', '```{r}', '#| label: a', 'x <- 1', '```', '<!-- note -->', '- item one'];
  const m = M.proseMask(lines, 'quarto');
  assert.strictEqual(m[1], null);
  assert.deepStrictEqual(m[4], { s: 2, e: 7, brk: true, solo: true });
  assert.deepStrictEqual(m[6], { s: 0, e: 10 });
  assert.strictEqual(m[8], null);
  assert.strictEqual(m[9], null);
  assert.strictEqual(m[11], null);
  assert.strictEqual(m[12].s, 2);
  const r = M.proseMask(["#' The mean of x.", "#' @param x A vector.", 'mean(x)', '# x <- 2', '# A plain note'], 'r');
  assert.strictEqual(r[0].s, 3);
  assert.ok(r[1] && r[1].brk);
  assert.strictEqual(r[2], null);
  assert.strictEqual(r[3], null);
  assert.ok(r[4]);
  assert.strictEqual(M.proseMask(['a: 1'], 'yaml'), null);
});

test('analyse() pairs changed sentences across hard-wrapped lines', () => {
  const base = ['# Results', '', 'The survey covered 40 sites. Rents did not', 'increase after the cap, and turnover', 'fell by a third.', '', 'Other text.'].join('\n');
  const side = ['# Results', '', 'The survey covered 40 sites. Rents did', 'increase after the cap, and turnover', 'fell by a third.', '', 'Other text.'].join('\n');
  const res = E.compute({ base, sides: [side] });
  const out = M.analyse(res, 'markdown');
  assert.strictEqual(out.items.length, 1);
  const it = out.items[0];
  assert.strictEqual(it.verdict, 'flip');
  // the sentence runs over three lines, starting on line 3 (index 2)
  assert.deepStrictEqual(it.b.lines.map(p => p.line), [2, 3, 4]);
  assert.strictEqual(it.anchor.line, 2);
  // the negation sits on line 3 of the old file
  const neg = it.rules.flags.find(f => f.kind === 'negation');
  assert.deepStrictEqual(neg.aLines, [{ line: 2, s: 39, e: 42 }]);
  assert.strictEqual(base.split('\n')[2].slice(39, 42), 'not');
});

test('analyse() leaves unchanged sentences and markup-only edits alone', () => {
  const base = 'First sentence stays. Second one *changes* here.\n';
  const side = 'First sentence stays. Second one **changes** here.\n';
  const out = M.analyse(E.compute({ base, sides: [side] }), 'markdown');
  assert.strictEqual(out.items.length, 0);
  const out2 = M.analyse(E.compute({ base: 'A cat sat. It was happy.\n', sides: ['A cat sat. It was not happy.\n'] }), 'markdown');
  assert.strictEqual(out2.items.length, 1);
  assert.strictEqual(out2.items[0].a.clean, 'It was happy.');
});

test('analyse() handles three-way results on each side', () => {
  const base = 'Rents rose. Wages fell.\n';
  const mine = 'Rents fell. Wages fell.\n';
  const theirs = 'Rents rose. Wages may have fallen.\n';
  const out = M.analyse(E.compute({ base, sides: [mine, theirs] }), 'markdown');
  const bySide = out.items.map(i => [i.side, i.verdict]).sort();
  assert.deepStrictEqual(bySide, [[1, 'flip'], [2, 'weaker']]);
});

test('model verdicts read both directions', () => {
  // [contradiction, entailment, neutral]
  assert.strictEqual(M.modelVerdict([0.9, 0.05, 0.05], [0.8, 0.1, 0.1]), 'flip');
  assert.strictEqual(M.modelVerdict([0.02, 0.9, 0.08], [0.03, 0.85, 0.12]), 'same');
  assert.strictEqual(M.modelVerdict([0.02, 0.2, 0.78], [0.03, 0.9, 0.07]), 'stronger');
  assert.strictEqual(M.modelVerdict([0.02, 0.9, 0.08], [0.03, 0.2, 0.77]), 'weaker');
  assert.strictEqual(M.modelVerdict([0.1, 0.3, 0.6], [0.2, 0.3, 0.5]), 'changed');
  const item = { rules: { verdict: 'numbers', flags: [] } };
  M.applyModel(item, { f: [0.02, 0.9, 0.08], b: [0.03, 0.85, 0.12] });
  assert.strictEqual(item.verdict, 'numbers');      // rules win over "same"
  M.applyModel(item, { f: [0.9, 0.05, 0.05], b: [0.8, 0.1, 0.1] });
  assert.strictEqual(item.verdict, 'flip');         // the model can raise it
});
