/*
 * worddiff engine: line and word diffs, two- and three-way alignment.
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * No dependencies. Works in browsers and in Node (for tests).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorddiffEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_EDIT_DISTANCE = 3000;   // beyond this, a region is shown as replaced
  var MAX_PAIR_CELLS = 40000;     // similarity pairing limit (lines x lines)
  var MIN_PAIR_SIM = 0.3;         // lines less similar than this are not paired
  var MIN_WORD_SIM = 0.2;         // below this, no word marks are drawn

  /* ------------------------------------------------------------------ */
  /* Myers O(ND) diff on arrays of integers                              */
  /* ops: [type, aIndex, bIndex]; type 0 equal, 1 delete, 2 insert       */
  /* ------------------------------------------------------------------ */

  function myers(a, b) {
    var n = a.length, m = b.length, ops = [], i;
    var pre = 0;
    while (pre < n && pre < m && a[pre] === b[pre]) pre++;
    var endA = n, endB = m;
    while (endA > pre && endB > pre && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    for (i = 0; i < pre; i++) ops.push([0, i, i]);
    var mid = myersCore(a, b, pre, endA, pre, endB);
    for (i = 0; i < mid.length; i++) ops.push(mid[i]);
    for (i = 0; i < n - endA; i++) ops.push([0, endA + i, endB + i]);
    return ops;
  }

  function replaceAll(a0, a1, b0, b1) {
    var ops = [], i;
    for (i = a0; i < a1; i++) ops.push([1, i, b0]);
    for (i = b0; i < b1; i++) ops.push([2, a1, i]);
    return ops;
  }

  function myersCore(a, b, a0, a1, b0, b1) {
    var N = a1 - a0, M = b1 - b0;
    if (N === 0 || M === 0) return replaceAll(a0, a1, b0, b1);
    if (Math.abs(N - M) > MAX_EDIT_DISTANCE) return replaceAll(a0, a1, b0, b1);
    // Fast lower bound: if minimum possible edit distance exceeds MAX_EDIT_DISTANCE,
    // bail out before allocating trace arrays.
    if (N + M > MAX_EDIT_DISTANCE) {
      var counts = new Map(), common = 0, ci, cv;
      if (N <= M) {
        for (ci = a0; ci < a1; ci++) counts.set(a[ci], (counts.get(a[ci]) || 0) + 1);
        for (ci = b0; ci < b1; ci++) {
          cv = counts.get(b[ci]);
          if (cv) { common++; counts.set(b[ci], cv - 1); }
        }
      } else {
        for (ci = b0; ci < b1; ci++) counts.set(b[ci], (counts.get(b[ci]) || 0) + 1);
        for (ci = a0; ci < a1; ci++) {
          cv = counts.get(a[ci]);
          if (cv) { common++; counts.set(a[ci], cv - 1); }
        }
      }
      if (N + M - 2 * common > MAX_EDIT_DISTANCE) return replaceAll(a0, a1, b0, b1);
    }
    var max = N + M;
    var maxD = max < MAX_EDIT_DISTANCE ? max : MAX_EDIT_DISTANCE;
    var off = maxD + 1;
    var v = new Int32Array(2 * maxD + 3);
    var trace = [];
    var d, k, x, y, found = -1;
    for (d = 0; d <= max; d++) {
      if (d > MAX_EDIT_DISTANCE) return replaceAll(a0, a1, b0, b1);
      for (k = -d; k <= d; k += 2) {
        if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1];
        else x = v[off + k - 1] + 1;
        y = x - k;
        while (x < N && y < M && a[a0 + x] === b[b0 + y]) { x++; y++; }
        v[off + k] = x;
        if (x >= N && y >= M) { found = d; break; }
      }
      trace.push(v.slice(off - d, off + d + 1));
      if (found >= 0) break;
    }
    // backtrack
    var rev = [];
    x = N; y = M;
    for (d = found; d > 0; d--) {
      var prev = trace[d - 1];           // indexes k + (d - 1)
      k = x - y;
      var pk;
      var vkm1 = (k - 1 >= -(d - 1) && k - 1 <= d - 1) ? prev[k - 1 + d - 1] : -1;
      var vkp1 = (k + 1 >= -(d - 1) && k + 1 <= d - 1) ? prev[k + 1 + d - 1] : -1;
      if (k === -d || (k !== d && vkm1 < vkp1)) pk = k + 1; else pk = k - 1;
      var px = prev[pk + d - 1], py = px - pk;
      while (x > px && y > py) { rev.push([0, a0 + x - 1, b0 + y - 1]); x--; y--; }
      if (x === px) rev.push([2, a0 + px, b0 + py]);   // insertion of b[py]
      else rev.push([1, a0 + px, b0 + py]);            // deletion of a[px]
      x = px; y = py;
    }
    while (x > 0 && y > 0) { rev.push([0, a0 + x - 1, b0 + y - 1]); x--; y--; }
    rev.reverse();
    return rev;
  }

  /* Group ops into hunks: {aS, aE, bS, bE} (half-open ranges). */
  function hunksFromOps(ops, n, m) {
    var hunks = [], cur = null, a = 0, b = 0;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op[0] === 0) {
        if (cur) { hunks.push(cur); cur = null; }
        a = op[1] + 1; b = op[2] + 1;
      } else {
        if (!cur) cur = { aS: a, aE: a, bS: b, bE: b };
        if (op[0] === 1) { cur.aE = op[1] + 1; a = cur.aE; }
        else { cur.bE = op[2] + 1; b = cur.bE; }
      }
    }
    if (cur) hunks.push(cur);
    return hunks;
  }

  /* ------------------------------------------------------------------ */
  /* Tokens                                                              */
  /* ------------------------------------------------------------------ */

  var TOKEN_RE;
  var WORD_RE;
  try {
    TOKEN_RE = new RegExp(
      '(\\s+)|(%[^%\\s]*%|<<-|->>|<-|->|\\|>|\\|\\||&&|==|!=|<=|>=|:::|::|\\.\\.\\.)|' +
      '([\\p{L}\\p{N}_]+(?:[\'\u2019.][\\p{L}\\p{N}_]+)*)|([\\s\\S])', 'gu');
    WORD_RE = new RegExp('[\\p{L}\\p{N}]+(?:[\'\u2019.\\-][\\p{L}\\p{N}]+)*', 'gu');
  } catch (e) {            // engines without Unicode property escapes
    TOKEN_RE = /(\s+)|(%[^%\s]*%|<<-|->>|<-|->|\|>|\|\||&&|==|!=|<=|>=|:::|::|\.\.\.)|([A-Za-z0-9_\u00c0-\uffff]+(?:['\u2019.][A-Za-z0-9_\u00c0-\uffff]+)*)|([\s\S])/g;
    WORD_RE = /[A-Za-z0-9\u00c0-\uffff]+(?:['\u2019.\-][A-Za-z0-9\u00c0-\uffff]+)*/g;
  }

  function tokenize(s) {
    var out = [], m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(s)) !== null) {
      out.push({ t: m[0], s: m.index, e: m.index + m[0].length, sp: m[1] !== undefined, w: m[3] !== undefined });
    }
    return out;
  }

  function countWords(s) {
    if (!s) return 0;
    var m = s.match(WORD_RE);
    return m ? m.length : 0;
  }

  /* Similarity of two lines: Dice coefficient on non-space tokens. */
  function lineSim(ta, tb) {
    var na = 0, nb = 0, common = 0, bag = new Map(), i, t, c;
    for (i = 0; i < ta.length; i++) {
      if (ta[i].sp) continue;
      na++; t = ta[i].t; bag.set(t, (bag.get(t) || 0) + 1);
    }
    for (i = 0; i < tb.length; i++) {
      if (tb[i].sp) continue;
      nb++; t = tb[i].t; c = bag.get(t);
      if (c) { common++; bag.set(t, c - 1); }
    }
    if (na === 0 && nb === 0) return 1;
    if (na === 0 || nb === 0) return 0;
    return 2 * common / (na + nb);
  }

  /* ------------------------------------------------------------------ */
  /* Word-level diff of two lines                                        */
  /* ------------------------------------------------------------------ */

  // Non-space tokens, each carrying the whitespace before it (pre) so that
  // the diff aligns words, never runs of spaces.
  function wordTokens(s) {
    var all = tokenize(s), out = [], pre = '', preStart = 0;
    for (var i = 0; i < all.length; i++) {
      var t = all[i];
      if (t.sp) { if (!pre) preStart = t.s; pre += t.t; continue; }
      out.push({ t: t.t, s: t.s, e: t.e, pre: pre, ps: pre ? preStart : t.s, sp: false });
      pre = '';
    }
    out.tail = pre;
    return out;
  }

  function wordDiff(a, b, maxLen) {
    if ((maxLen && (a.length > maxLen || b.length > maxLen))) {
      return { aMarks: [], bMarks: [], segs: [{ t: 'del', text: a }, { t: 'ins', text: b }], sim: 0, whole: true, addedWords: countWords(b), removedWords: countWords(a) };
    }
    var ta = wordTokens(a), tb = wordTokens(b);
    var ids = new Map(), ia = [], ib = [], i;
    function id(t) { var v = ids.get(t); if (v === undefined) { v = ids.size; ids.set(t, v); } return v; }
    for (i = 0; i < ta.length; i++) ia.push(id(ta[i].t));
    for (i = 0; i < tb.length; i++) ib.push(id(tb[i].t));
    var ops = myers(ia, ib);

    // segments in order, merging runs of the same type
    var segs = [];
    function push(t, tok) {
      var last = segs[segs.length - 1];
      if (last && last.t === t) { last.toks.push(tok); }
      else segs.push({ t: t, toks: [tok] });
    }
    for (i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op[0] === 0) push('eq', { a: ta[op[1]], b: tb[op[2]] });
      else if (op[0] === 1) push('del', { a: ta[op[1]] });
      else push('ins', { b: tb[op[2]] });
    }
    // order del before ins inside each change run
    segs = normaliseRuns(segs);
    // semantic cleanup: a tiny equality wedged between changes becomes a change
    // Single linear pass (segments are already normalised, so every interior eq
    // has non-eq neighbours on both sides).
    var cleaned = [], needsNorm = false;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (i > 0 && i < segs.length - 1 &&
          s.t === 'eq' && s.toks.length === 1 && s.toks[0].a.t.length <= 3 &&
          segs[i - 1].t !== 'eq' && segs[i + 1].t !== 'eq') {
        cleaned.push({ t: 'del', toks: [{ a: s.toks[0].a }] });
        cleaned.push({ t: 'ins', toks: [{ b: s.toks[0].b }] });
        needsNorm = true;
      } else {
        cleaned.push(s);
      }
    }
    if (needsNorm) segs = normaliseRuns(cleaned);

    // similarity
    var eqNon = 0, nonA = 0, nonB = 0;
    for (i = 0; i < ta.length; i++) if (!ta[i].sp) nonA++;
    for (i = 0; i < tb.length; i++) if (!tb[i].sp) nonB++;
    segs.forEach(function (sg) { if (sg.t === 'eq') sg.toks.forEach(function (k) { if (!k.a.sp) eqNon++; }); });
    var sim = (nonA + nonB) === 0 ? 1 : 2 * eqNon / (nonA + nonB);

    var aMarks = [], bMarks = [], out = [], addedWords = 0, removedWords = 0;
    segs.forEach(function (sg) {
      var first, last, st, en;
      if (sg.t === 'del') {
        first = sg.toks[0].a; last = sg.toks[sg.toks.length - 1].a;
        st = first.s; en = last.e;
        aMarks.push([st, en]); removedWords += countWords(a.slice(st, en));
        out.push({ t: 'del', text: a.slice(first.ps, en) });
      } else {
        first = sg.toks[0].b; last = sg.toks[sg.toks.length - 1].b;
        st = first.s; en = last.e;
        if (sg.t === 'ins') { bMarks.push([st, en]); addedWords += countWords(b.slice(st, en)); out.push({ t: 'ins', text: b.slice(first.ps, en) }); }
        else {
          // an unchanged run keeps the space before it even where the new line starts with it
          var aFirst = sg.toks[0].a;
          out.push({ t: 'eq', text: (first.pre || (out.length ? aFirst.pre : '')) + b.slice(first.s, en) });
        }
      }
    });
    if (tb.tail) out.push({ t: 'eq', text: tb.tail });
    if (!ta.length && !tb.length) out = [{ t: 'eq', text: b }];
    // leading spaces of a deletion or insertion sit outside the mark
    var tidy = [];
    out.forEach(function (sg) {
      if (sg.t !== 'eq') {
        var ws = /^\s+/.exec(sg.text);
        if (ws && ws[0].length < sg.text.length) {
          tidy.push({ t: 'eq', text: ws[0] });
          sg = { t: sg.t, text: sg.text.slice(ws[0].length) };
        }
      }
      var last = tidy[tidy.length - 1];
      if (last && last.t === 'eq' && sg.t === 'eq') last.text += sg.text; else tidy.push(sg);
    });
    out = tidy;
    var whole = sim < MIN_WORD_SIM;
    return {
      aMarks: whole ? [] : tidyMarks(aMarks, a),
      bMarks: whole ? [] : tidyMarks(bMarks, b),
      segs: whole ? [{ t: 'del', text: a }, { t: 'ins', text: b }] : out,
      sim: sim, whole: whole, addedWords: addedWords, removedWords: removedWords
    };
  }

  function appendAll(dst, src) {
    for (var j = 0; j < src.length; j++) dst.push(src[j]);
  }

  // Within each maximal run of non-equal segments, put all deletions first.
  function normaliseRuns(segs) {
    var out = [], i = 0;
    while (i < segs.length) {
      if (segs[i].t === 'eq') {
        var last = out[out.length - 1];
        if (last && last.t === 'eq') appendAll(last.toks, segs[i].toks);
        else out.push({ t: 'eq', toks: segs[i].toks.slice() });
        i++; continue;
      }
      var dels = [], inss = [];
      while (i < segs.length && segs[i].t !== 'eq') {
        if (segs[i].t === 'del') appendAll(dels, segs[i].toks); else appendAll(inss, segs[i].toks);
        i++;
      }
      if (dels.length) out.push({ t: 'del', toks: dels });
      if (inss.length) out.push({ t: 'ins', toks: inss });
    }
    return out;
  }

  // Trim whitespace off mark ends; merge marks separated only by whitespace.
  function tidyMarks(marks, s) {
    var out = [];
    marks.forEach(function (m) {
      var st = m[0], en = m[1];
      while (st < en && /\s/.test(s.charAt(st))) st++;
      while (en > st && /\s/.test(s.charAt(en - 1))) en--;
      if (en <= st) return;
      var last = out[out.length - 1];
      if (last && /^\s*$/.test(s.slice(last[1], st))) last[1] = en;
      else out.push([st, en]);
    });
    return out;
  }

  function unionMarks(lists) {
    var all = [];
    lists.forEach(function (l) { if (l) all = all.concat(l); });
    all.sort(function (x, y) { return x[0] - y[0]; });
    var out = [];
    all.forEach(function (m) {
      var last = out[out.length - 1];
      if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
      else out.push([m[0], m[1]]);
    });
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Pair deleted and inserted lines inside a changed region            */
  /* Returns rows [aIdx|null, bIdx|null, paired:boolean]                */
  /* ------------------------------------------------------------------ */

  function pairLines(aToks, bToks) {
    var m = aToks.length, n = bToks.length, rows = [], i, j, k;
    if (m === 0 || n === 0 || m * n > MAX_PAIR_CELLS) {
      var lim = Math.max(m, n);
      for (i = 0; i < lim; i++) rows.push([i < m ? i : null, i < n ? i : null, i < m && i < n]);
      return rows;
    }
    // Pre-encode non-space tokens to compact integer IDs so the DP loop avoids
    // allocating a Map on every (i, j) cell.
    var tokId = new Map(), nextId = 0;
    function encodeTokens(toks) {
      var ids = [], ti, t, v;
      for (ti = 0; ti < toks.length; ti++) {
        if (toks[ti].sp) continue;
        t = toks[ti].t;
        v = tokId.get(t);
        if (v === undefined) { v = nextId++; tokId.set(t, v); }
        ids.push(v);
      }
      return ids;
    }
    var aEnc = new Array(m), bEnc = new Array(n);
    for (i = 0; i < m; i++) aEnc[i] = encodeTokens(aToks[i]);
    for (j = 0; j < n; j++) bEnc[j] = encodeTokens(bToks[j]);

    var counts = new Int32Array(nextId);
    var used = new Int32Array(nextId);
    var stamp = new Int32Array(nextId);
    var curStamp = 0;

    // DP maximising total similarity of matched pairs, order preserved
    var S = [], T = [];
    for (i = 0; i <= m; i++) { S.push(new Float64Array(n + 1)); T.push(new Int8Array(n + 1)); }
    for (i = 1; i <= m; i++) {
      var ai = aEnc[i - 1], na = ai.length;
      for (k = 0; k < na; k++) counts[ai[k]]++;
      for (j = 1; j <= n; j++) {
        var best = S[i - 1][j], tr = 1;
        if (S[i][j - 1] > best) { best = S[i][j - 1]; tr = 2; }
        var bj = bEnc[j - 1], nb = bj.length, sim;
        if (na === 0 && nb === 0) {
          sim = 1;
        } else if (na === 0 || nb === 0 || 2 * (na < nb ? na : nb) < MIN_PAIR_SIM * (na + nb)) {
          sim = 0;
        } else {
          curStamp++;
          var common = 0, id, c, u;
          for (k = 0; k < nb; k++) {
            id = bj[k];
            c = counts[id];
            if (c === 0) continue;
            u = stamp[id] === curStamp ? used[id] : 0;
            if (u < c) {
              common++;
              stamp[id] = curStamp;
              used[id] = u + 1;
            }
          }
          sim = 2 * common / (na + nb);
        }
        if (sim >= MIN_PAIR_SIM && S[i - 1][j - 1] + sim > best) { best = S[i - 1][j - 1] + sim; tr = 3; }
        S[i][j] = best; T[i][j] = tr;
      }
      for (k = 0; k < na; k++) counts[ai[k]] = 0;
    }
    var matches = [];
    i = m; j = n;
    while (i > 0 && j > 0) {
      if (T[i][j] === 3) { matches.push([i - 1, j - 1]); i--; j--; }
      else if (T[i][j] === 1) i--;
      else j--;
    }
    matches.reverse();
    // emit rows; unmatched lines in each gap are zipped side by side
    var pa = 0, pb = 0;
    function gap(toA, toB) {
      var da = toA - pa, db = toB - pb, g = Math.max(da, db);
      for (var q = 0; q < g; q++) rows.push([q < da ? pa + q : null, q < db ? pb + q : null, false]);
      pa = toA; pb = toB;
    }
    matches.forEach(function (mt) {
      gap(mt[0], mt[1]);
      rows.push([mt[0], mt[1], true]);
      pa = mt[0] + 1; pb = mt[1] + 1;
    });
    gap(m, n);
    return rows;
  }

  /* ------------------------------------------------------------------ */
  /* Text helpers                                                        */
  /* ------------------------------------------------------------------ */

  function splitLines(text) {
    if (text === null || text === undefined) return null;
    var lines = String(text).split(/\r\n|\n|\r/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  function keyFor(line, ignoreWhitespace) {
    return ignoreWhitespace ? line.replace(/\s+/g, ' ').trim() : line;
  }

  /* ------------------------------------------------------------------ */
  /* Alignment: base against one or two sides                            */
  /* ------------------------------------------------------------------ */

  function buildHunkPrefix(hunks) {
    var pref = new Int32Array(hunks.length + 1);
    for (var i = 0; i < hunks.length; i++) {
      var h = hunks[i];
      pref[i + 1] = pref[i] + (h.bE - h.bS) - (h.aE - h.aS);
    }
    return pref;
  }

  // Binary search over strictly ordered non-overlapping hunks.
  function deltaEndLE(hunks, pref, pos) {
    var lo = 0, hi = hunks.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (hunks[mid].aE <= pos) lo = mid + 1; else hi = mid;
    }
    return pref[lo];
  }

  function deltaEndLT(hunks, pref, pos) {
    var lo = 0, hi = hunks.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (hunks[mid].aE < pos) lo = mid + 1; else hi = mid;
    }
    return pref[lo];
  }

  function deltaStartLE(hunks, pref, pos) {
    var lo = 0, hi = hunks.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (hunks[mid].aS <= pos) lo = mid + 1; else hi = mid;
    }
    return pref[lo];
  }

  /*
   * texts: { base: string|null, sides: [string|null, ...] } (1 or 2 sides)
   * opts:  { ignoreWhitespace, maxLineLength }
   */
  function compute(texts, opts) {
    opts = opts || {};
    var ignoreWs = !!opts.ignoreWhitespace;
    var maxLen = opts.maxLineLength || 20000;
    var baseLines = splitLines(texts.base) || [];
    var sideLines = texts.sides.map(function (t) { return splitLines(t) || []; });
    var absent = [texts.base === null || texts.base === undefined]
      .concat(texts.sides.map(function (t) { return t === null || t === undefined; }));
    var nSides = sideLines.length;

    // integer ids for lines
    var ids = new Map();
    function idsOf(lines) {
      return lines.map(function (l) {
        var k = keyFor(l, ignoreWs), v = ids.get(k);
        if (v === undefined) { v = ids.size; ids.set(k, v); }
        return v;
      });
    }
    var baseIds = idsOf(baseLines);
    var sideIds = sideLines.map(idsOf);

    // token cache
    var tokCache = new Map();
    function toks(which, i) {
      var key = which + ':' + i, v = tokCache.get(key);
      if (!v) {
        var line = which === -1 ? baseLines[i] : sideLines[which][i];
        v = tokenize(line.length > maxLen ? line.slice(0, maxLen) : line);
        tokCache.set(key, v);
      }
      return v;
    }

    // hunks for each side relative to base
    // Changes separated only by a few blank lines form one block, so that a
    // rewritten paragraph can pair with its new version across the gap.
    function mergeAcrossBlanks(hunks) {
      var out = [];
      hunks.forEach(function (h) {
        var last = out[out.length - 1];
        if (last && h.aS - last.aE <= 3) {
          var blank = true;
          for (var i = last.aE; i < h.aS; i++) if (baseLines[i].trim() !== '') { blank = false; break; }
          if (blank) { last.aE = h.aE; last.bE = h.bE; return; }
        }
        out.push({ aS: h.aS, aE: h.aE, bS: h.bS, bE: h.bE });
      });
      return out;
    }
    var sideHunks = sideIds.map(function (ids2) { return mergeAcrossBlanks(hunksFromOps(myers(baseIds, ids2))); });
    var sidePrefs = sideHunks.map(buildHunkPrefix);

    // merge hunk ranges into regions (closed-interval intersection on base)
    var all = [];
    sideHunks.forEach(function (hs, s) { hs.forEach(function (h) { all.push({ s: s, h: h }); }); });
    all.sort(function (x, y) { return x.h.aS - y.h.aS || x.h.aE - y.h.aE; });
    var regions = [];
    all.forEach(function (it) {
      var last = regions[regions.length - 1];
      if (last && it.h.aS <= last.E) {
        last.E = Math.max(last.E, it.h.aE);
        last.items.push(it);
      } else {
        regions.push({ S: it.h.aS, E: it.h.aE, items: [it] });
      }
    });

    var rows = [], blocks = [];
    var nBase = baseLines.length;

    // Equal stretches can be long; compute offsets via O(log H) prefix sums.
    function equalRange(from, to) {
      if (from >= to) return;
      var offs = [];
      for (var s = 0; s < nSides; s++) {
        offs.push(deltaEndLE(sideHunks[s], sidePrefs[s], from));
      }
      for (var i = from; i < to; i++) {
        var cells = [{ line: i, kind: 'equal' }];
        for (s = 0; s < nSides; s++) cells.push({ line: i + offs[s], kind: 'equal' });
        rows.push({ cells: cells, region: -1 });
      }
    }

    var stats = [];
    for (var s0 = 0; s0 < nSides; s0++) stats.push({ added: 0, removed: 0, blocks: 0, addedLines: 0, removedLines: 0 });

    var p = 0;
    regions.forEach(function (R, rIdx) {
      equalRange(p, R.S);
      var L = R.E - R.S;
      // side ranges and pairing
      var perSide = [];
      for (var s = 0; s < nSides; s++) {
        var has = R.items.some(function (it) { return it.s === s; });
        var start = R.S + deltaEndLT(sideHunks[s], sidePrefs[s], R.S);
        var end = R.E + deltaStartLE(sideHunks[s], sidePrefs[s], R.E);
        var at = new Array(L).fill(null), pre = [];
        for (var k = 0; k <= L; k++) pre.push([]);
        if (!has) {
          for (k = 0; k < L; k++) at[k] = { line: start + k, paired: true };
        } else {
          stats[s].blocks++;
          var M2 = end - start;
          if (L === 0 || M2 === 0 || L * M2 > MAX_PAIR_CELLS) {
            var lim2 = L > M2 ? L : M2;
            for (k = 0; k < lim2; k++) {
              if (k >= L) pre[L].push(start + k);
              else at[k] = k < M2 ? { line: start + k, paired: true } : null;
            }
          } else {
            var aT = [], bT = [];
            for (k = 0; k < L; k++) aT.push(toks(-1, R.S + k));
            for (k = start; k < end; k++) bT.push(toks(s, k));
            var pr = pairLines(aT, bT), nextBase = 0;
            // rows without a base line attach before the next base line
            pr.forEach(function (row) {
              if (row[0] === null) pre[nextBase].push(start + row[1]);
              else {
                at[row[0]] = row[1] === null ? null : { line: start + row[1], paired: row[2] };
                nextBase = row[0] + 1;
              }
            });
          }
        }
        perSide.push({ has: has, start: start, end: end, at: at, pre: pre });
      }

      // conflict: two or more sides changed this region, differently
      var changedSides = perSide.filter(function (ps) { return ps.has; });
      var conflict = false;
      if (nSides > 1 && changedSides.length > 1) {
        var txt = changedSides.map(function (ps, i) {
          var si = perSide.indexOf(ps);
          return sideLines[si].slice(ps.start, ps.end).map(function (l) { return keyFor(l, ignoreWs); }).join('\n');
        });
        conflict = txt.some(function (t) { return t !== txt[0]; });
      }

      var firstRow = rows.length;
      for (var kk = 0; kk <= L; kk++) {
        // inserted lines (no base line) before base line kk
        var depth = 0;
        perSide.forEach(function (ps) { depth = Math.max(depth, ps.pre[kk].length); });
        for (var q = 0; q < depth; q++) {
          var cells = [{ line: null, kind: 'filler' }];
          perSide.forEach(function (ps, si) {
            var ln = ps.pre[kk][q];
            if (ln === undefined) cells.push({ line: null, kind: 'filler' });
            else {
              cells.push({ line: ln, kind: 'ins' });
              stats[si].added += countWords(sideLines[si][ln]); stats[si].addedLines++;
            }
          });
          rows.push({ cells: cells, region: rIdx, conflict: conflict });
        }
        if (kk === L) break;
        var bi = R.S + kk, bLine = baseLines[bi];
        var bcell = { line: bi, kind: 'equal' }, bmarks = [], anyDiff = false, allGone = nSides > 0;
        var rowCells = [bcell];
        perSide.forEach(function (ps, si) {
          var a = ps.at[kk];
          if (!a) {
            rowCells.push({ line: null, kind: 'filler' });
            anyDiff = true;
            stats[si].removed += countWords(bLine); stats[si].removedLines++;
            return;
          }
          allGone = false;
          var sLine = sideLines[si][a.line];
          if (keyFor(sLine, ignoreWs) === keyFor(bLine, ignoreWs)) {
            rowCells.push({ line: a.line, kind: 'equal' });
            return;
          }
          anyDiff = true;
          var wd = a.paired
            ? wordDiff(bLine, sLine, maxLen)
            : { aMarks: [], bMarks: [], segs: [{ t: 'del', text: bLine }, { t: 'ins', text: sLine }], whole: true, addedWords: countWords(sLine), removedWords: countWords(bLine) };
          stats[si].added += wd.addedWords; stats[si].removed += wd.removedWords;
          stats[si].addedLines++; stats[si].removedLines++;
          bmarks.push(wd.aMarks);
          rowCells.push({ line: a.line, kind: 'change', marks: wd.bMarks, segs: wd.segs, whole: wd.whole });
        });
        if (anyDiff) {
          bcell.kind = allGone ? 'del' : 'change';
          bcell.marks = unionMarks(bmarks);
        }
        rows.push({ cells: rowCells, region: rIdx, conflict: conflict });
      }
    var blkObj = { row: firstRow, lastRow: rows.length - 1, conflict: conflict,
                   sides: perSide.map(function (ps) { return ps.has; }),
                   aStart: R.S, aEnd: R.E,
                   bStart: perSide[0].start, bEnd: perSide[0].end };
      if (nSides === 1) {
        var cosm = classifyCosmetic(baseLines, sideLines[0], blkObj);
        if (cosm) { blkObj.cosmetic = true; blkObj.cosmeticReason = cosm; }
      }
      blocks.push(blkObj);
      p = R.E;
    });
    equalRange(p, nBase);

    if (nSides === 1 && blocks.length >= 2) {
      detectMoves(baseLines, sideLines[0], blocks, rows);
    }

    return {
      lines: [baseLines].concat(sideLines),     // [base, side1, side2]
      absent: absent,
      rows: rows,                               // cells: [base, side1, (side2)]
      blocks: blocks,
      stats: stats,
      words: [countWords(baseLines.join('\n'))].concat(sideLines.map(function (l) { return countWords(l.join('\n')); }))
    };
  }

  function normWs(lines) {
    return lines.join(' ').replace(/\s+/g, ' ').trim();
  }

  function normTypo(s) {
    return s.replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\u2014/g, '---')
      .replace(/\u2013/g, '--')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Classify a two-way block as purely cosmetic (blank lines, whitespace,
  // line re-wrapping, or typographic quote/dash tweaks), or null if substantive.
  function classifyCosmetic(baseLines, sideLines, blk) {
    var a = baseLines.slice(blk.aStart, blk.aEnd);
    var b = sideLines.slice(blk.bStart, blk.bEnd);
    var na = normWs(a), nb = normWs(b);
    if (!na && !nb) return 'blank';
    if (na === nb) return a.length === b.length ? 'whitespace' : 'rewrap';
    if (normTypo(na) === normTypo(nb)) return 'punctuation';
    return null;
  }

  var MAX_MOVE_COMPS = 25000;     // cap fuzzy move comparisons on huge diffs

  // Pair deleted and inserted line runs in different blocks whose normalized
  // content moved to another location in the file (exact or >= 0.85 similarity).
  function detectMoves(baseLines, sideLines, blocks, rows) {
    var dels = [], inss = [];
    blocks.forEach(function (blk, bi) {
      if (blk.cosmetic) return;
      var dLines = [], iLines = [], dFirst = -1, iFirst = -1;
      for (var r = blk.row; r <= blk.lastRow; r++) {
        var c0 = rows[r].cells[0], c1 = rows[r].cells[1];
        if (c0.kind === 'del' && c0.line !== null) {
          if (dFirst < 0) dFirst = c0.line;
          dLines.push(baseLines[c0.line]);
        }
        if (c1.kind === 'ins' && c1.line !== null) {
          if (iFirst < 0) iFirst = c1.line;
          iLines.push(sideLines[c1.line]);
        }
      }
      var dt = normWs(dLines), it = normWs(iLines);
      if (dt.length >= 20) dels.push({ bi: bi, blk: blk, text: dt, line: dFirst + 1 });
      if (it.length >= 20) inss.push({ bi: bi, blk: blk, text: it, line: iFirst + 1 });
    });
    if (!dels.length || !inss.length) return;

    var usedD = Object.create(null), usedI = Object.create(null), moveId = 0;

    // 1. Exact matches in O(D + I) via hash map (preserves lowest bi priority).
    var insByText = new Map(), i, j;
    for (i = 0; i < inss.length; i++) {
      var list = insByText.get(inss[i].text);
      if (!list) { list = []; insByText.set(inss[i].text, list); }
      list.push(inss[i]);
    }
    for (i = 0; i < dels.length; i++) {
      var d = dels[i];
      var cands = insByText.get(d.text);
      if (!cands) continue;
      for (j = 0; j < cands.length; j++) {
        var cand = cands[j];
        if (cand.bi === d.bi || usedI[cand.bi]) continue;
        usedD[d.bi] = true; usedI[cand.bi] = true;
        moveId++;
        d.blk.move = { id: moveId, role: 'from', peer: cand.bi, peerLine: cand.line, exact: true };
        cand.blk.move = { id: moveId, role: 'to', peer: d.bi, peerLine: d.line, exact: true };
        break;
      }
    }

    // 2. Fuzzy matches (>= 0.85 Dice) on remaining unmatched entries using length
    // windowing, integer-encoded tokens, and a hard comparison budget.
    var remD = [], remI = [];
    for (i = 0; i < dels.length; i++) if (!usedD[dels[i].bi]) remD.push(dels[i]);
    for (i = 0; i < inss.length; i++) if (!usedI[inss[i].bi]) remI.push(inss[i]);
    if (!remD.length || !remI.length) return;

    remI.sort(function (x, y) { return x.text.length - y.text.length || x.bi - y.bi; });
    var tokId = new Map(), nextId = 0;
    function encodeStr(s) {
      var toks = tokenize(s), ids = [], ti, t, v;
      for (ti = 0; ti < toks.length; ti++) {
        if (toks[ti].sp) continue;
        t = toks[ti].t;
        v = tokId.get(t);
        if (v === undefined) { v = nextId++; tokId.set(t, v); }
        ids.push(v);
      }
      return ids;
    }
    for (i = 0; i < remD.length; i++) remD[i].ids = encodeStr(remD[i].text);
    for (i = 0; i < remI.length; i++) remI[i].ids = encodeStr(remI[i].text);

    var counts = new Int32Array(nextId);
    var used = new Int32Array(nextId);
    var stamp = new Int32Array(nextId);
    var curStamp = 0, comps = 0, pairs = [];

    for (i = 0; i < remD.length && comps < MAX_MOVE_COMPS; i++) {
      var dm = remD[i], dLen = dm.text.length;
      var loLen = dLen * 0.75, hiLen = dLen / 0.75;
      // Binary search first remI with length >= loLen
      var lo = 0, hi = remI.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (remI[mid].text.length < loLen) lo = mid + 1; else hi = mid;
      }
      if (lo >= remI.length || remI[lo].text.length > hiLen) continue;
      var dIds = dm.ids, na = dIds.length, k;
      if (na === 0) continue;
      for (k = 0; k < na; k++) counts[dIds[k]]++;
      for (j = lo; j < remI.length && remI[j].text.length <= hiLen; j++) {
        var im = remI[j];
        if (dm.bi === im.bi) continue;
        var iIds = im.ids, nb = iIds.length;
        if (nb === 0 || 2 * (na < nb ? na : nb) < 0.85 * (na + nb)) continue;
        if (++comps > MAX_MOVE_COMPS) break;
        curStamp++;
        var common = 0, id, c, u;
        for (k = 0; k < nb; k++) {
          id = iIds[k];
          c = counts[id];
          if (c === 0) continue;
          u = stamp[id] === curStamp ? used[id] : 0;
          if (u < c) {
            common++;
            stamp[id] = curStamp;
            used[id] = u + 1;
          }
        }
        var sim = 2 * common / (na + nb);
        if (sim >= 0.85) pairs.push({ d: dm, ins: im, sim: sim, exact: false });
      }
      for (k = 0; k < na; k++) counts[dIds[k]] = 0;
    }

    pairs.sort(function (x, y) { return (y.sim - x.sim) || (x.d.bi - y.d.bi) || (x.ins.bi - y.ins.bi); });
    pairs.forEach(function (p) {
      if (usedD[p.d.bi] || usedI[p.ins.bi]) return;
      usedD[p.d.bi] = true; usedI[p.ins.bi] = true;
      moveId++;
      p.d.blk.move = { id: moveId, role: 'from', peer: p.ins.bi, peerLine: p.ins.line, exact: false };
      p.ins.blk.move = { id: moveId, role: 'to', peer: p.d.bi, peerLine: p.d.line, exact: false };
    });
  }

  // Return new lines for side 0 with block `bi` reverted back to base.
  function revertBlock(res, bi) {
    if (!res || !res.blocks || bi < 0 || bi >= res.blocks.length) return null;
    var blk = res.blocks[bi], base = res.lines[0], side = res.lines[1];
    if (!base || !side) return null;
    return side.slice(0, blk.bStart).concat(base.slice(blk.aStart, blk.aEnd), side.slice(blk.bEnd));
  }

  return {
    compute: compute,
    revertBlock: revertBlock,
    wordDiff: wordDiff,
    tokenize: tokenize,
    countWords: countWords,
    splitLines: splitLines,
    myers: myers,
    pairLines: pairLines,
    lineSim: lineSim,
    _internal: { hunksFromOps: hunksFromOps, tidyMarks: tidyMarks }
  };
});
