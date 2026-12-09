// Run with: node --test tools/js-tests/
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../inst/htmlwidgets/lib/worddiff/worddiff-engine.js');

function lcsLen(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length];
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

test('myers produces a minimal edit script that rebuilds both inputs', () => {
  const r = rng(42);
  for (let t = 0; t < 300; t++) {
    const a = Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 5));
    const b = Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 5));
    const ops = E.myers(a, b);
    const ra = [], rb = [];
    let eq = 0;
    for (const [ty, i, j] of ops) {
      if (ty === 0) { ra.push(a[i]); rb.push(b[j]); eq++; assert.strictEqual(a[i], b[j]); }
      else if (ty === 1) ra.push(a[i]);
      else rb.push(b[j]);
    }
    assert.deepStrictEqual(ra, a);
    assert.deepStrictEqual(rb, b);
    assert.strictEqual(eq, lcsLen(a, b), 'equal count should be the LCS length');
  }
});

function randomText(r, n, vocab) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    const w = Math.floor(r() * 6);
    lines.push(Array.from({ length: w }, () => vocab[Math.floor(r() * vocab.length)]).join(' '));
  }
  return lines;
}

function mutate(r, lines) {
  const out = lines.slice();
  const edits = Math.floor(r() * 6);
  for (let e = 0; e < edits; e++) {
    const k = Math.floor(r() * (out.length + 1));
    const op = r();
    if (op < 0.33 && out.length) out.splice(Math.min(k, out.length - 1), 1);
    else if (op < 0.66) out.splice(k, 0, 'new line ' + Math.floor(r() * 100));
    else if (out.length) { const i = Math.min(k, out.length - 1); out[i] = out[i] + ' edited'; }
  }
  return out;
}

function checkCoverage(res) {
  const nPanes = res.lines.length;
  for (let p = 0; p < nPanes; p++) {
    const seen = [];
    for (const row of res.rows) {
      const c = row.cells[p];
      if (c.line !== null) seen.push(c.line);
    }
    assert.deepStrictEqual(seen, res.lines[p].map((_, i) => i), 'pane ' + p + ' must show every line once, in order');
  }
  // equal cells really are equal
  for (const row of res.rows) {
    const base = row.cells[0];
    for (let p = 1; p < nPanes; p++) {
      const c = row.cells[p];
      if (c.kind === 'equal') assert.strictEqual(res.lines[p][c.line], res.lines[0][base.line]);
    }
  }
}

test('two-way alignment shows every line of both versions, in order', () => {
  const r = rng(7);
  const vocab = ['alpha', 'beta', 'gamma', 'x', '<-', 'fit', '(', ')', 'the', 'data'];
  for (let t = 0; t < 200; t++) {
    const a = randomText(r, Math.floor(r() * 25), vocab);
    const b = mutate(r, a);
    const res = E.compute({ base: a.join('\n'), sides: [b.join('\n')] });
    checkCoverage(res);
  }
});

test('three-way alignment shows every line of all versions, in order', () => {
  const r = rng(99);
  const vocab = ['one', 'two', 'three', 'four', 'five'];
  for (let t = 0; t < 200; t++) {
    const base = randomText(r, Math.floor(r() * 25), vocab);
    const mine = mutate(r, base), theirs = mutate(r, base);
    const res = E.compute({ base: base.join('\n'), sides: [mine.join('\n'), theirs.join('\n')] });
    checkCoverage(res);
  }
});

test('word diff marks only the changed words in prose', () => {
  const wd = E.wordDiff('We sampled 40 sites in 2019.', 'We sampled 42 sites in 2019 and 2020.');
  const a = 'We sampled 40 sites in 2019.', b = 'We sampled 42 sites in 2019 and 2020.';
  assert.deepStrictEqual(wd.aMarks.map(([s, e]) => a.slice(s, e)), ['40']);
  assert.deepStrictEqual(wd.bMarks.map(([s, e]) => b.slice(s, e)), ['42', 'and 2020']);
  assert.strictEqual(wd.addedWords, 3);
  assert.strictEqual(wd.removedWords, 1);
});

test('R operators are single tokens', () => {
  const toks = E.tokenize('x <- df |> filter(a %in% b, c == 1)').filter(t => !t.sp).map(t => t.t);
  for (const op of ['<-', '|>', '%in%', '==']) assert.ok(toks.includes(op), op);
  const wd = E.wordDiff('fit <- lm(y ~ x, data = d)', 'fit <- lm(y ~ x + z, data = d)');
  const b = 'fit <- lm(y ~ x + z, data = d)';
  assert.deepStrictEqual(wd.bMarks.map(([s, e]) => b.slice(s, e)), ['+ z']);
});

test('identifiers with dots and decimals stay whole; sentence full stops split', () => {
  const t = E.tokenize('data.frame 3.14 end.').filter(x => !x.sp).map(x => x.t);
  assert.deepStrictEqual(t, ['data.frame', '3.14', 'end', '.']);
});

test('added and deleted files', () => {
  const added = E.compute({ base: null, sides: ['a\nb\n'] });
  assert.strictEqual(added.rows.length, 2);
  assert.ok(added.rows.every(r => r.cells[1].kind === 'ins' && r.cells[0].kind === 'filler'));
  assert.deepStrictEqual(added.absent, [true, false]);
  const deleted = E.compute({ base: 'a\nb', sides: [null] });
  assert.ok(deleted.rows.every(r => r.cells[0].kind === 'del'));
});

test('CRLF and LF compare equal; ignore whitespace option', () => {
  const r1 = E.compute({ base: 'a\r\nb\r\n', sides: ['a\nb\n'] });
  assert.strictEqual(r1.blocks.length, 0);
  const r2 = E.compute({ base: 'a  b', sides: ['a b '] }, { ignoreWhitespace: true });
  assert.strictEqual(r2.blocks.length, 0);
  const r3 = E.compute({ base: 'a  b', sides: ['a b '] });
  assert.strictEqual(r3.blocks.length, 1);
});

test('similar lines are paired, dissimilar ones are not', () => {
  const base = ['The cat sat on the mat.', 'Completely different words here.'];
  const side = ['Completely different words here!', 'An unrelated new sentence appears.'];
  const res = E.compute({ base: base.join('\n'), sides: [side.join('\n')] });
  checkCoverage(res);
  const paired = res.rows.find(r => r.cells[0].line === 1);
  assert.strictEqual(paired.cells[1].line, 0);
  assert.strictEqual(paired.cells[1].kind, 'change');
  assert.ok(!paired.cells[1].whole);
});

test('three-way conflicts are flagged; identical changes are not', () => {
  const base = 'a\nb\nc\n';
  const c1 = E.compute({ base, sides: ['a\nB1\nc\n', 'a\nB2\nc\n'] });
  assert.strictEqual(c1.blocks.length, 1);
  assert.strictEqual(c1.blocks[0].conflict, true);
  const c2 = E.compute({ base, sides: ['a\nB\nc\n', 'a\nB\nc\n'] });
  assert.strictEqual(c2.blocks[0].conflict, false);
  const c3 = E.compute({ base, sides: ['A\nb\nc\n', 'a\nb\nC\n'] });
  assert.strictEqual(c3.blocks.length, 2);
  assert.ok(c3.blocks.every(b => !b.conflict));
});

test('stats count words added and removed', () => {
  const res = E.compute({ base: 'one two three\nfour', sides: ['one two four three\nfour\nfive six'] });
  assert.strictEqual(res.stats[0].added, 3);
  assert.strictEqual(res.stats[0].removed, 0);
  assert.deepStrictEqual(res.words, [4, 7]);
});

test('large files stay fast', () => {
  const r = rng(3);
  const vocab = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod'.split(' ');
  const a = randomText(r, 5000, vocab);
  const b = a.slice();
  for (let i = 0; i < 200; i++) b[Math.floor(r() * b.length)] += ' changed';
  const t0 = Date.now();
  const res = E.compute({ base: a.join('\n'), sides: [b.join('\n')] });
  const ms = Date.now() - t0;
  checkCoverage(res);
  assert.ok(ms < 2000, 'took ' + ms + ' ms');
});

test('revertBlock restores one block at a time (modify, insert, delete)', () => {
  const base = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6'];
  const side = ['line 1', 'LINE TWO', 'line 3', 'line 4', 'added A', 'added B', 'line 5'];
  const res = E.compute({ base: base.join('\n'), sides: [side.join('\n')] });
  assert.strictEqual(res.blocks.length, 3);
  // Revert block 0 (modify)
  const r0 = E.revertBlock(res, 0);
  assert.deepStrictEqual(r0, ['line 1', 'line 2', 'line 3', 'line 4', 'added A', 'added B', 'line 5']);
  // Revert block 1 (pure insertion)
  const r1 = E.revertBlock(res, 1);
  assert.deepStrictEqual(r1, ['line 1', 'LINE TWO', 'line 3', 'line 4', 'line 5']);
  // Revert block 2 (pure deletion)
  const r2 = E.revertBlock(res, 2);
  assert.deepStrictEqual(r2, ['line 1', 'LINE TWO', 'line 3', 'line 4', 'added A', 'added B', 'line 5', 'line 6']);
  assert.strictEqual(E.revertBlock(res, 99), null);
});

test('moved paragraphs are paired (exact and lightly edited)', () => {
  const base = [
    '# Intro',
    '',
    'We excavated forty trenches along the river terrace in 2019.',
    '',
    'Context paragraph A stays in place.',
    'Context paragraph B stays in place.',
    '',
    '# Discussion',
    '',
    'Closing remarks remain unchanged.'
  ].join('\n');
  const side = [
    '# Intro',
    '',
    'Context paragraph A stays in place.',
    'Context paragraph B stays in place.',
    '',
    '# Discussion',
    '',
    'We excavated forty trenches along the river terrace in 2019.',
    '',
    'Closing remarks remain unchanged.'
  ].join('\n');
  const res = E.compute({ base, sides: [side] });
  const from = res.blocks.find(b => b.move && b.move.role === 'from');
  const to = res.blocks.find(b => b.move && b.move.role === 'to');
  assert.ok(from && to, 'expected paired moved blocks');
  assert.strictEqual(from.move.exact, true);
  assert.strictEqual(to.move.exact, true);
  assert.strictEqual(res.blocks[from.move.peer], to);
  assert.strictEqual(res.blocks[to.move.peer], from);

  // Lightly edited moved paragraph (similarity >= 0.85)
  const sideEdited = side.replace('in 2019.', 'in 2020.');
  const res2 = E.compute({ base, sides: [sideEdited] });
  const from2 = res2.blocks.find(b => b.move && b.move.role === 'from');
  const to2 = res2.blocks.find(b => b.move && b.move.role === 'to');
  assert.ok(from2 && to2, 'expected lightly edited moved blocks');
  assert.strictEqual(from2.move.exact, false);
});

test('cosmetic changes (blank, whitespace, rewrap, typography) are classified; substantive edits are not', () => {
  const base = [
    'Line with  double   space.',
    'Stable anchor one.',
    'A long sentence wrapped across',
    'two separate lines here.',
    'Stable anchor two.',
    'She said "hello" -- it\'s fine.',
    'Stable anchor three.',
    'We sampled 40 sites.'
  ].join('\n');
  const side = [
    'Line with double space.',
    'Stable anchor one.',
    'A long sentence wrapped across two separate lines here.',
    'Stable anchor two.',
    'She said \u201chello\u201d \u2013 it\u2019s fine.',
    'Stable anchor three.',
    'We sampled 42 sites.'
  ].join('\n');
  const res = E.compute({ base, sides: [side] });
  assert.strictEqual(res.blocks.length, 4);
  assert.strictEqual(res.blocks[0].cosmeticReason, 'whitespace');
  assert.strictEqual(res.blocks[1].cosmeticReason, 'rewrap');
  assert.strictEqual(res.blocks[2].cosmeticReason, 'punctuation');
  assert.ok(!res.blocks[3].cosmetic, 'substantive change must not be cosmetic');
});
