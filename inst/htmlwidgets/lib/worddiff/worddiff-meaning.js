/*
 * worddiff meaning checks.
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * Flags changed sentences whose meaning may have moved: flipped, stronger,
 * weaker, or with different numbers. Two stages:
 *
 *   1. Rules look for exact words: negation, opposite words, comparison
 *      signs, hedges and boosters, causal and associational verbs,
 *      quantifiers and numbers. They are instant and deterministic.
 *   2. An optional entailment model (nli-deberta-v3-xsmall) reads each
 *      changed pair of sentences in both directions. It runs in a Web
 *      Worker with Transformers.js, from files the R session serves, so no
 *      text leaves the computer.
 *
 * Both stages give hints to check, never verdicts. Rules and sentence
 * pairing run in Node for tests; the model needs a browser.
 */
(function (root, factory) {
  var engine = root && root.WorddiffEngine;
  if (!engine && typeof require === 'function') engine = require('./worddiff-engine.js');
  var api = factory(engine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorddiffMeaning = api;
})(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Word lists                                                          */
  /* ------------------------------------------------------------------ */

  function words(s) {
    var o = Object.create(null);
    s.split(/\s+/).forEach(function (w) { if (w) o[w] = 1; });
    return o;
  }

  var NEG = words('not no never none nor neither nobody nothing nowhere without cannot');

  // [plus words, minus words]. A word may sit in more than one group.
  var OPPOSITES = [
    ['increase increases increased increasing rise rises rose risen rising grow grows grew grown growing climb climbs climbed',
     'decrease decreases decreased decreasing fall falls fell fallen falling decline declines declined declining drop drops dropped dropping shrink shrinks shrank shrunk shrinking reduce reduces reduced reducing reduction'],
    ['more greater', 'less fewer'],
    ['most', 'least fewest'],
    ['higher highest', 'lower lowest'],
    ['high', 'low'],
    ['larger largest bigger biggest', 'smaller smallest'],
    ['large big', 'small little'],
    ['wide broad', 'narrow'],
    ['above', 'below'],
    ['positive positively', 'negative negatively'],
    ['strengthen strengthens strengthened strengthening stronger strongest', 'weaken weakens weakened weakening weaker weakest'],
    ['strong strongly', 'weak weakly'],
    ['improve improves improved improving improvement', 'worsen worsens worsened worsening deteriorate deteriorates deteriorated deterioration'],
    ['support supports supported supporting', 'contradict contradicts contradicted contradicting undermine undermines undermined refute refutes refuted'],
    ['confirm confirms confirmed confirming', 'disconfirm disconfirms disconfirmed refute refutes refuted'],
    ['accept accepts accepted accepting', 'reject rejects rejected rejecting'],
    ['significant significantly', 'insignificant nonsignificant non-significant'],
    ['present presence', 'absent absence'],
    ['include includes included including inclusion', 'exclude excludes excluded excluding exclusion'],
    ['before earlier', 'after later'],
    ['earliest', 'latest'],
    ['older oldest', 'younger youngest'],
    ['maximum', 'minimum'],
    ['majority', 'minority'],
    ['benefit benefits beneficial', 'harm harms harmful detrimental'],
    ['promote promotes promoted promoting facilitate facilitates facilitated enhance enhances enhanced encourage encourages encouraged',
     'inhibit inhibits inhibited inhibiting hinder hinders hindered impede impedes impeded suppress suppresses suppressed discourage discourages discouraged'],
    ['success successful successfully succeed succeeds succeeded', 'failure unsuccessful unsuccessfully fail fails failed'],
    ['overestimate overestimates overestimated overestimation', 'underestimate underestimates underestimated underestimation'],
    ['true', 'false'],
    ['correct correctly', 'incorrect incorrectly'],
    ['consistent consistently', 'inconsistent inconsistently'],
    ['likely', 'unlikely'],
    ['agree agrees agreed agreement', 'disagree disagrees disagreed disagreement'],
    ['allow allows allowed permit permits permitted enable enables enabled', 'prevent prevents prevented prohibit prohibits prohibited'],
    ['gain gains gained', 'loss losses lose loses lost'],
    ['north northern', 'south southern'],
    ['east eastern', 'west western'],
    ['upper', 'lower'],
    ['inside interior internal', 'outside exterior external'],
    ['early', 'late'],
    ['first', 'last'],
    ['warmer warming', 'cooler cooling'],
    ['wetter', 'drier']
  ];
  var OPP = Object.create(null);
  OPPOSITES.forEach(function (g, gi) {
    [0, 1].forEach(function (pole) {
      g[pole].split(/\s+/).forEach(function (w) { (OPP[w] = OPP[w] || []).push({ g: gi, p: pole }); });
    });
  });

  var HEDGE = words('may might could possibly perhaps potentially probably presumably plausibly arguably apparently ' +
    'tentatively likely suggest suggests suggested suggesting suggestive somewhat partly partially seemingly conceivably');
  var HEDGE_VERB = words('appear appears appeared seem seems seemed');
  var BOOST = words('show shows showed shown demonstrate demonstrates demonstrated demonstrating prove proves proved proven ' +
    'establish establishes established establishing confirm confirms confirmed confirming reveal reveals revealed ' +
    'clearly certainly definitely definitively undoubtedly conclusively unequivocally unambiguously obviously evidently surely indisputably must');

  var CAUSAL = words('cause causes caused causing causal causally causation drive drives drove driven produce produces produced ' +
    'determine determines determined because effect effects impact impacts impacted influence influences influenced affect affects affected');
  var CAUSAL_BI = { lead: 'to', leads: 'to', led: 'to', leading: 'to', result: 'in', results: 'in', resulted: 'in', resulting: 'in',
    due: 'to', owing: 'to', responsible: 'for', contribute: 'to', contributes: 'to', contributed: 'to' };
  var ASSOC = words('associated association associations associate correlate correlates correlated correlation correlations ' +
    'correlational linked link links related relationship relationships co-occur co-occurs co-occurred covary covaries covaried ' +
    'coincide coincides coincided accompanied predict predicts predicted');

  var SCOPE = Object.create(null);
  [['all every each always entire entirely universally invariably wholly', 4],
   ['most majority generally usually typically mostly largely mainly predominantly often frequently commonly many widely', 3],
   ['some several sometimes occasionally various', 2],
   ['few rarely seldom minority hardly scarcely', 1]].forEach(function (r) {
    r[0].split(' ').forEach(function (w) { SCOPE[w] = r[1]; });
  });

  var NUMWORD = words('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen ' +
    'seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion ' +
    'half twice double triple dozen');

  var SEV = { same: 0, changed: 1, weaker: 2, numbers: 3, stronger: 4, flip: 5 };
  var LABEL = { flip: 'Meaning flipped?', stronger: 'Stronger claim?', weaker: 'Weaker claim?',
    numbers: 'Numbers changed', changed: 'Meaning changed?', same: 'Same meaning' };
  var ICON = { flip: '!', stronger: '\u25b2', weaker: '\u25bc', numbers: '#', changed: '\u2248', same: '\u2713' };
  var TO_CHECK = { flip: 1, stronger: 1, weaker: 1, numbers: 1 };

  /* ------------------------------------------------------------------ */
  /* Tokens for the rules                                                */
  /* ------------------------------------------------------------------ */

  // Skipped: inline code, link targets, HTML tags, URLs, bracketed
  // citations, LaTeX references, other LaTeX commands, @keys. Kept:
  // numbers, comparison signs and words.
  var SCAN_RE = new RegExp([
    '(`[^`]*`)',                                                     // 1 inline code
    '(\\]\\([^)]*\\))',                                              // 2 link target
    '(<\\/?[A-Za-z][^>\\n]*>)',                                      // 3 HTML tag
    '(https?:\\/\\/[^\\s)>\\]]+)',                                   // 4 URL
    '(\\[[^\\]]*@[^\\]]*\\])',                                       // 5 [@citation]
    '(\\\\(?:cite[a-zA-Z]*|ref|eqref|autoref|cref|Cref|label|pageref)\\*?(?:\\[[^\\]]*\\])*\\{[^}]*\\})', // 6 LaTeX refs
    '(\\\\[A-Za-z]+)',                                               // 7 other LaTeX command
    '([-\\u2212]?(?:\\d+(?:[.,]\\d+)*|\\.\\d+)(?:\\s?%)?)',          // 8 number
    '(\\u2264|\\u2265|[<>]=?)',                                      // 9 comparison sign
    '(@[\\w:#$%&+?~\\/.-]*\\w)',                                     // 10 @key or cross-reference
    "([A-Za-z\\u00c0-\\u024f]+(?:[-'\\u2019][A-Za-z\\u00c0-\\u024f]+)*)" // 11 word
  ].join('|'), 'g');

  var TEX_SIGN = { le: '<', leq: '<', lt: '<', ge: '>', geq: '>', gt: '>' };

  function normNum(raw) {
    var pct = /%$/.test(raw);
    var s = raw.replace(/[\s%]/g, '').replace('\u2212', '-');
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) { var v = Number(s); if (isFinite(v)) s = String(v); }
    return s + (pct ? '%' : '');
  }

  function scan(text) {
    var out = [], m;
    SCAN_RE.lastIndex = 0;
    while ((m = SCAN_RE.exec(text)) !== null) {
      var s = m.index, raw = m[0];
      if (m[7]) {
        var cmd = raw.slice(1);
        if (TEX_SIGN[cmd]) out.push({ k: 's', t: TEX_SIGN[cmd], raw: raw, s: s, e: s + raw.length });
        continue;
      }
      if (m[8]) {
        // a minus straight after a word or bracket is a range dash: 10-20
        if (/^[-\u2212]/.test(raw) && s > 0 && /[\w.)\]]/.test(text.charAt(s - 1))) { raw = raw.slice(1); s += 1; }
        out.push({ k: 'n', t: normNum(raw), raw: raw, s: s, e: s + raw.length });
        continue;
      }
      if (m[9]) {
        var prev = s > 0 ? text.charAt(s - 1) : '';
        if (prev === '-' || prev === '=' || prev === '<' || prev === '>') continue;   // arrows such as -> and <=>
        out.push({ k: 's', t: raw.charAt(0) === '<' || raw === '\u2264' ? '<' : '>', raw: raw, s: s, e: s + raw.length });
        continue;
      }
      if (m[11]) {
        var t = raw.toLowerCase().replace(/\u2019/g, "'");
        out.push({ k: NUMWORD[t] ? 'n' : 'w', t: t, raw: raw, s: s, e: s + raw.length });
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Rules                                                               */
  /* ------------------------------------------------------------------ */

  function q(s) { return '\u201c' + s + '\u201d'; }
  function spans(toks) { return toks.map(function (t) { return [t.s, t.e]; }); }
  function listOf(toks) { return toks.map(function (t) { return q(t.raw); }).join(', '); }

  // Multiset difference by token text: what a has that b lacks, and back.
  function msDiff(ta, tb) {
    var count = Object.create(null), removed = [], added = [];
    tb.forEach(function (t) { count[t.t] = (count[t.t] || 0) + 1; });
    ta.forEach(function (t) { if (count[t.t]) count[t.t]--; else removed.push(t); });
    var countA = Object.create(null);
    ta.forEach(function (t) { countA[t.t] = (countA[t.t] || 0) + 1; });
    tb.forEach(function (t) { if (countA[t.t]) countA[t.t]--; else added.push(t); });
    return { removed: removed, added: added };
  }

  function negators(ws) {
    return ws.filter(function (t, i) {
      var next = ws[i + 1] ? ws[i + 1].t : '';
      if (t.t === 'not' && next === 'only') return false;      // not only ... but also
      if (t.t === 'no' && next === 'doubt') return false;      // no doubt
      return !!NEG[t.t] || /n't$/.test(t.t);
    });
  }

  function dice(wa, wb) {
    var skip = function (t) { return !NEG[t.t] && !/n't$/.test(t.t); };
    var a = wa.filter(skip), b = wb.filter(skip);
    if (!a.length && !b.length) return 1;
    var d = msDiff(a, b), common = a.length - d.removed.length;
    return 2 * common / (a.length + b.length);
  }

  function opposites(wa, wb) {
    function poles(ws) {
      var by = Object.create(null);
      ws.forEach(function (t) {
        (OPP[t.t] || []).forEach(function (gp) { (by[gp.g] = by[gp.g] || []).push({ p: gp.p, tok: t }); });
      });
      return by;
    }
    var pa = poles(wa), pb = poles(wb), out = [];
    Object.keys(pa).forEach(function (g) {
      var A = pa[g], B = pb[g];
      if (!B) return;
      var seqA = A.map(function (x) { return x.p; }).join(''), seqB = B.map(function (x) { return x.p; }).join('');
      if (seqA === seqB) return;
      var flipped = false;
      if (A.length === B.length) flipped = true;
      else {
        var ua = seqA.replace(/(.)\1+/g, '$1'), ub = seqB.replace(/(.)\1+/g, '$1');
        flipped = ua.length === 1 && ub.length === 1 && ua !== ub;
      }
      if (!flipped) return;
      var fa = [], fb = [];
      for (var i = 0; i < Math.max(A.length, B.length); i++) {
        if (A.length === B.length && A[i].p === B[i].p) continue;
        if (A[i]) fa.push(A[i].tok);
        if (B[i]) fb.push(B[i].tok);
      }
      out.push({ a: fa, b: fb });
    });
    // a word in two groups (lower, refute) should be reported once
    var seen = Object.create(null);
    return out.filter(function (o) {
      var k = o.a.map(function (t) { return t.s; }).join(',') + '|' + o.b.map(function (t) { return t.s; }).join(',');
      if (seen[k]) return false;
      seen[k] = 1; return true;
    });
  }

  function signs(ts) { return ts.filter(function (t) { return t.k === 's'; }); }

  function certainty(ws) {
    var hedges = [], boosts = [];
    ws.forEach(function (t, i) {
      var next = ws[i + 1] ? ws[i + 1].t : '';
      if (HEDGE[t.t]) { if (t.t !== 'may' || t.raw === 'may') hedges.push(t); }
      else if (HEDGE_VERB[t.t] && (next === 'to' || next === 'that')) hedges.push(t);
      else if (BOOST[t.t]) boosts.push(t);
    });
    var level = boosts.length && !hedges.length ? 3 : hedges.length && !boosts.length ? 1 : 2;
    return { level: level, hedges: hedges, boosts: boosts };
  }

  function causal(ws) {
    var c = [], a = [];
    ws.forEach(function (t, i) {
      var next = ws[i + 1] ? ws[i + 1].t : '';
      if (CAUSAL[t.t] || (CAUSAL_BI[t.t] && CAUSAL_BI[t.t] === next)) c.push(t);
      else if (ASSOC[t.t]) a.push(t);
    });
    return { level: c.length ? 2 : a.length ? 1 : 0, toks: c.length ? c : a };
  }

  function scope(ws) {
    var best = 0, tok = null;
    ws.forEach(function (t, i) {
      var lv = SCOPE[t.t];
      if (t.t === 'few' && i > 0 && ws[i - 1].t === 'a') lv = 2;   // a few = some
      if (lv && lv > best) { best = lv; tok = t; }
    });
    return { level: best, tok: tok };
  }

  function rules(a, b) {
    var ta = scan(a), tb = scan(b), flags = [];
    var wa = ta.filter(function (t) { return t.k === 'w'; }), wb = tb.filter(function (t) { return t.k === 'w'; });

    // negation and opposite words
    var na = negators(wa), nb = negators(wb);
    var negFlip = (na.length % 2) !== (nb.length % 2);
    var opp = opposites(wa, wb);
    if (negFlip) {
      var nd = msDiff(na, nb), how = [];
      if (nd.added.length) how.push('added: ' + listOf(nd.added));
      if (nd.removed.length) how.push('removed: ' + listOf(nd.removed));
      var verdict = 'flip', text = 'Negation ' + how.join('; ');
      if (opp.length) { verdict = 'changed'; text += ', and an opposite word changed too, so the two may cancel out'; }
      else if (dice(wa, wb) < 0.5) { verdict = 'changed'; text += ', in a reworded sentence'; }
      flags.push({ kind: 'negation', verdict: verdict, text: text, a: spans(nd.removed), b: spans(nd.added) });
    }
    opp.forEach(function (o) {
      flags.push({ kind: 'opposite', verdict: negFlip ? 'changed' : 'flip',
        text: 'Opposite word: ' + listOf(o.a) + ' \u2192 ' + listOf(o.b), a: spans(o.a), b: spans(o.b) });
    });

    // comparison signs: p < .05 against p > .05
    var sa = signs(ta), sb = signs(tb);
    if (sa.length && sb.length) {
      var seqA = sa.map(function (t) { return t.t; }).join(''), seqB = sb.map(function (t) { return t.t; }).join('');
      if (seqA !== seqB && (sa.length === sb.length || (/^(.)\1*$/.test(seqA) && /^(.)\1*$/.test(seqB)))) {
        var fa = [], fb = [];
        for (var i = 0; i < Math.max(sa.length, sb.length); i++) {
          if (sa[i] && sb[i] && sa[i].t === sb[i].t) continue;
          if (sa[i]) fa.push(sa[i]);
          if (sb[i]) fb.push(sb[i]);
        }
        flags.push({ kind: 'sign', verdict: 'flip', text: 'Comparison reversed: ' + listOf(fa) + ' \u2192 ' + listOf(fb), a: spans(fa), b: spans(fb) });
      }
    }

    // hedges and boosters
    var ca = certainty(wa), cb = certainty(wb);
    if (ca.level !== cb.level) {
      var stronger = cb.level > ca.level;
      var hd = msDiff(ca.hedges, cb.hedges), bd = msDiff(ca.boosts, cb.boosts), parts = [];
      var gone = stronger ? hd.removed.concat(bd.removed) : bd.removed.concat(hd.removed);
      var come = stronger ? bd.added.concat(hd.added) : hd.added.concat(bd.added);
      if (stronger) {
        if (hd.removed.length) parts.push('hedge ' + listOf(hd.removed) + ' removed');
        if (bd.added.length) parts.push(listOf(bd.added) + ' added');
      } else {
        if (hd.added.length) parts.push('hedge ' + listOf(hd.added) + ' added');
        if (bd.removed.length) parts.push(listOf(bd.removed) + ' removed');
      }
      if (!parts.length) parts.push(stronger ? 'fewer hedges' : 'more hedges');
      flags.push({ kind: 'certainty', verdict: stronger ? 'stronger' : 'weaker',
        text: (stronger ? 'Firmer wording: ' : 'Softer wording: ') + parts.join('; '), a: spans(gone), b: spans(come) });
    }

    // association against cause
    var ka = causal(wa), kb = causal(wb);
    if (ka.level && kb.level && ka.level !== kb.level) {
      var up = kb.level > ka.level;
      flags.push({ kind: 'causal', verdict: up ? 'stronger' : 'weaker',
        text: (up ? 'Association became cause: ' : 'Cause became association: ') + listOf(ka.toks) + ' \u2192 ' + listOf(kb.toks),
        a: spans(ka.toks), b: spans(kb.toks) });
    }

    // quantifiers
    var qa = scope(wa), qb = scope(wb);
    if (qa.level && qb.level && qa.level !== qb.level) {
      var wider = qb.level > qa.level;
      // few against most or all reverses the claim rather than widening it
      var reversed = Math.min(qa.level, qb.level) === 1 && Math.max(qa.level, qb.level) >= 3;
      flags.push({ kind: 'scope', verdict: reversed ? 'flip' : wider ? 'stronger' : 'weaker',
        text: (reversed ? 'Opposite scope: ' : wider ? 'Broader scope: ' : 'Narrower scope: ') +q(qa.tok.raw) + ' \u2192 ' + q(qb.tok.raw),
        a: spans([qa.tok]), b: spans([qb.tok]) });
    } else if (!qa.level && qb.level === 4) {
      flags.push({ kind: 'scope', verdict: 'stronger', text: 'Broader scope: ' + q(qb.tok.raw) + ' added', a: [], b: spans([qb.tok]) });
    } else if (qa.level === 4 && !qb.level) {
      flags.push({ kind: 'scope', verdict: 'weaker', text: 'Narrower scope: ' + q(qa.tok.raw) + ' removed', a: spans([qa.tok]), b: [] });
    }

    // numbers
    var nd2 = msDiff(ta.filter(function (t) { return t.k === 'n'; }), tb.filter(function (t) { return t.k === 'n'; }));
    if (nd2.removed.length || nd2.added.length) {
      var raws = function (ts) { return ts.slice(0, 4).map(function (t) { return t.raw; }).join(', ') + (ts.length > 4 ? ', \u2026' : ''); };
      var nt = nd2.removed.length && nd2.added.length ? 'Numbers changed: ' + raws(nd2.removed) + ' \u2192 ' + raws(nd2.added)
        : nd2.removed.length ? 'Numbers removed: ' + raws(nd2.removed) : 'Numbers added: ' + raws(nd2.added);
      flags.push({ kind: 'numbers', verdict: 'numbers', text: nt, a: spans(nd2.removed), b: spans(nd2.added) });
    }

    var v = null;
    flags.forEach(function (f) { if (!v || SEV[f.verdict] > SEV[v]) v = f.verdict; });
    return { verdict: v, flags: flags };
  }

  /* ------------------------------------------------------------------ */
  /* Which lines are prose                                               */
  /* ------------------------------------------------------------------ */

  function isEscaped(str, idx) {
    var bs = 0;
    for (var i = idx - 1; i >= 0 && str.charAt(i) === '\\'; i--) bs++;
    return (bs % 2) === 1;
  }

  function findUnescaped(str, needle, from) {
    var idx = str.indexOf(needle, from || 0);
    while (idx >= 0 && isEscaped(str, idx)) idx = str.indexOf(needle, idx + needle.length);
    return idx;
  }

  function isFenceClose(line, fenceCh, fenceLen) {
    var i = 0, n = line.length, count = 0;
    while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t')) i++;
    while (i < n && line.charAt(i) === fenceCh) { count++; i++; }
    if (count < fenceLen) return false;
    while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t' || line.charAt(i) === '\r')) i++;
    return i === n;
  }

  /* Return index of an unclosed HTML comment '<!--' outside inline backticks, or -1. */
  function findUnclosedHtmlComment(line) {
    if (line.indexOf('<!--') < 0) return -1;
    var i = 0, n = line.length;
    while (i < n) {
      var ch = line.charAt(i);
      if (ch === '`') {
        var te = i;
        while (te < n && line.charAt(te) === '`') te++;
        var tLen = te - i, j = te, closed = -1;
        while (j < n) {
          if (line.charAt(j) === '`') {
            var ce = j;
            while (ce < n && line.charAt(ce) === '`') ce++;
            if (ce - j === tLen) { closed = ce; break; }
            j = ce;
          } else j++;
        }
        i = closed >= 0 ? closed : te;
        continue;
      }
      if (ch === '<' && line.slice(i, i + 4) === '<!--') {
        var endIdx = line.indexOf('-->', i + 4);
        if (endIdx < 0) return i;
        i = endIdx + 3;
        continue;
      }
      i++;
    }
    return -1;
  }

  var MATH_ENV_RE = /^\s*\\begin\{(equation|align|alignat|gather|multline|eqnarray|flalign|displaymath)(\*?)\}/;
  var LATEX_BLOCK_ENV_RE = /^\s*\\begin\{(verbatim|lstlisting|minted|equation|align|alignat|gather|multline|eqnarray|flalign|displaymath)(\*?)\}/;

  // For each line: null, or { s, e } (the prose part), brk (starts a new
  // paragraph unit) and solo (a unit on its own, such as a heading).
  function proseMask(lines, lang) {
    var out = [], i, line, m;
    if (lang === 'quarto' || lang === 'markdown') {
      var front = false, fenceCh = '', fenceLen = 0, comment = false, mathClose = null;
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        if (i === 0 && line.charCodeAt(0) === 0xFEFF) line = line.slice(1);
        if (i === 0 && /^---\s*$/.test(line)) { front = true; out.push(null); continue; }
        if (front) { if (/^(---|\.\.\.)\s*$/.test(line)) front = false; out.push(null); continue; }
        if (fenceLen) {
          if (isFenceClose(line, fenceCh, fenceLen)) { fenceCh = ''; fenceLen = 0; }
          out.push(null); continue;
        }
        if (!comment && !mathClose) {
          m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
          if (m && !(m[1].charAt(0) === '`' && m[2].indexOf('`') >= 0)) {
            fenceCh = m[1].charAt(0); fenceLen = m[1].length;
            out.push(null); continue;
          }
        }
        if (comment) { if (line.indexOf('-->') >= 0) comment = false; out.push(null); continue; }
        if (/^\s*<!--/.test(line)) { if (line.indexOf('-->') < 0) comment = true; out.push(null); continue; }
        if (mathClose) {
          var closedMath = mathClose === '$$' || mathClose === '\\]'
            ? findUnescaped(line, mathClose, 0) >= 0
            : line.indexOf(mathClose) >= 0;
          if (closedMath) mathClose = null;
          out.push(null); continue;
        }
        if (/^\s*\$\$/.test(line)) {
          var openAt = line.indexOf('$$');
          if (findUnescaped(line, '$$', openAt + 2) < 0) mathClose = '$$';
          out.push(null); continue;
        }
        if (/^\s*\\\[/.test(line)) {
          var bOpenAt = line.indexOf('\\[');
          if (findUnescaped(line, '\\]', bOpenAt + 2) < 0) mathClose = '\\]';
          out.push(null); continue;
        }
        m = MATH_ENV_RE.exec(line);
        if (m) {
          var endTag = '\\end{' + m[1] + m[2] + '}';
          if (line.indexOf(endTag, m.index + m[0].length) < 0) mathClose = endTag;
          out.push(null); continue;
        }
        if (!line.trim() || /^\s*#\|/.test(line) || /^\s*:::/.test(line) || /^\s*<[^>]+>\s*$/.test(line) ||
            /^\s*\{[#.][^{}]*\}\s*$/.test(line) ||
            /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line) || /^\s*\[[^\]^][^\]]*\]:\s/.test(line) ||
            /^\s*\{\{</.test(line) || /^\s*\\(newpage|pagebreak|clearpage|newcommand|renewcommand|providecommand|DeclareMathOperator)\b/.test(line)) { out.push(null); continue; }
        var e = line.length;
        var uc = findUnclosedHtmlComment(line);
        if (uc >= 0) {
          comment = true;
          e = uc;
          if (!line.slice(0, e).trim()) { out.push(null); continue; }
        }
        var work = e < line.length ? line.slice(0, e) : line;
        if ((m = /^(#{1,6})\s+/.exec(work))) {
          var attr = /\s*\{[#.][^}]*\}\s*$/.exec(work);
          out.push({ s: m[0].length, e: attr ? attr.index : e, brk: true, solo: true }); continue;
        }
        if (/^\s*\|/.test(work)) { out.push({ s: 0, e: e, brk: true, solo: true }); continue; }
        if ((m = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/.exec(work))) { out.push({ s: m[0].length, e: e, brk: true }); continue; }
        if ((m = /^\s*(?:>\s?)+/.exec(work))) { out.push({ s: m[0].length, e: e }); continue; }
        if ((m = /^\[\^[^\]]+\]:\s*/.exec(work))) { out.push({ s: m[0].length, e: e, brk: true }); continue; }
        out.push({ s: 0, e: e });
      }
      return out;
    }
    if (lang === 'latex') {
      var latexClose = null;
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        if (i === 0 && line.charCodeAt(0) === 0xFEFF) line = line.slice(1);
        if (latexClose) {
          var lcFound = latexClose === '$$' || latexClose === '\\]'
            ? findUnescaped(line, latexClose, 0) >= 0
            : line.indexOf(latexClose) >= 0;
          if (lcFound) latexClose = null;
          out.push(null); continue;
        }
        m = LATEX_BLOCK_ENV_RE.exec(line);
        if (m) {
          var lEnd = '\\end{' + m[1] + m[2] + '}';
          if (line.indexOf(lEnd, m.index + m[0].length) < 0) latexClose = lEnd;
          out.push(null); continue;
        }
        if (/^\s*\\\[/.test(line)) {
          var lb = line.indexOf('\\[');
          if (findUnescaped(line, '\\]', lb + 2) < 0) latexClose = '\\]';
          out.push(null); continue;
        }
        if (/^\s*\$\$/.test(line)) {
          var ld = line.indexOf('$$');
          if (findUnescaped(line, '$$', ld + 2) < 0) latexClose = '$$';
          out.push(null); continue;
        }
        if (!line.trim() || /^\s*%/.test(line) || /^\s*\\[A-Za-z]+\*?(\[[^\]]*\])?(\{[^}]*\})*\s*(%.*)?$/.test(line) && !/^\s*\\(item|section|subsection|subsubsection|paragraph|caption)\b/.test(line)) {
          if ((m = /^\s*\\(section|subsection|subsubsection|paragraph|caption)\*?\{/.exec(line))) {
            var close = line.lastIndexOf('}');
            out.push({ s: m[0].length, e: close > m[0].length ? close : line.length, brk: true, solo: true }); continue;
          }
          out.push(null); continue;
        }
        if ((m = /^\s*\\item(\[[^\]]*\])?\s*/.exec(line))) { out.push({ s: m[0].length, e: line.length, brk: true }); continue; }
        var pc = line.search(/(^|[^\\])%/);
        out.push({ s: 0, e: pc >= 0 ? pc + (line.charAt(pc) === '%' ? 0 : 1) : line.length });
      }
      return out;
    }
    if (lang === 'r') {
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        m = /^\s*#'\s?/.exec(line);
        if (m) {
          var rest = line.slice(m[0].length), tag = /^@(param|field|slot|section)\s+[^\s:]+:?\s*|^@\w+\s*/.exec(rest);
          if (tag && tag[0].length === rest.length) { out.push(null); continue; }
          if (!rest.trim()) { out.push(null); continue; }
          out.push({ s: m[0].length + (tag ? tag[0].length : 0), e: line.length, brk: !!tag }); continue;
        }
        m = /^\s*#+(?!!)\s?/.exec(line);
        if (m) {
          var body = line.slice(m[0].length);
          // commented-out code is not prose
          if (!body.trim() || /<-|->|[{};]\s*$|^\s*(library|if|for|while|function|return)\b|\w\(.*\)\s*$|^[-=#*_\s]+$/.test(body)) { out.push(null); continue; }
          out.push({ s: m[0].length, e: line.length }); continue;
        }
        out.push(null);
      }
      return out;
    }
    if (lang === 'text') {
      for (i = 0; i < lines.length; i++) out.push(lines[i].trim() ? { s: 0, e: lines[i].length } : null);
      return out;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Sentences                                                           */
  /* ------------------------------------------------------------------ */

  var ABBR = /(?:^|[\s(\[])(?:e\.g|i\.e|et al|cf|vs|etc|approx|ca|c|fig|figs|eq|eqs|no|nos|vol|pp|p|dr|mr|mrs|ms|prof|st|sect|sec|ch|ed|eds|tab|ref|refs|inc|ltd|jr|sr|resp|viz|al|n\.d)\.$/i;

  // Join consecutive prose lines into units, keeping a map back to lines.
  function units(lines, mask, from, to) {
    var out = [], cur = null;
    for (var i = from; i <= to; i++) {
      var mk = mask[i];
      if (!mk) { cur = null; continue; }
      if (mk.brk || !cur) { cur = { text: '', map: [] }; out.push(cur); }
      else cur.text += ' ';
      cur.map.push({ line: i, s: mk.s, e: mk.e, at: cur.text.length });
      cur.text += lines[i].slice(mk.s, mk.e);
      if (mk.solo) cur = null;
    }
    return out;
  }

  function splitSentences(text) {
    var out = [], start = 0, re = /[.!?]+["'\u201d\u2019)\]]*(?=\s+["'\u201c\u2018(\[*_]?[A-Z0-9])/g, m;
    function push(s, e) {
      while (s < e && /\s/.test(text.charAt(s))) s++;
      while (e > s && /\s/.test(text.charAt(e - 1))) e--;
      if (e > s && /[A-Za-z0-9]/.test(text.slice(s, e))) out.push([s, e]);
    }
    while ((m = re.exec(text)) !== null) {
      var end = m.index + m[0].length;
      var before = text.slice(Math.max(start, m.index - 14), m.index + 1);
      if (m[0].charAt(0) === '.' && (ABBR.test(before) || /(?:^|\s)[A-Z]\.$/.test(before))) continue;
      push(start, end); start = end;
    }
    push(start, text.length);
    return out;
  }

  // Offsets in a unit back to [line, start, end] pieces.
  function mapRange(unit, s, e) {
    var out = [];
    unit.map.forEach(function (m) {
      var len = m.e - m.s, lo = Math.max(s, m.at), hi = Math.min(e, m.at + len);
      if (hi > lo) out.push({ line: m.line, s: m.s + (lo - m.at), e: m.s + (hi - m.at) });
    });
    return out;
  }

  /* Text the model reads: markup and citation keys taken out. */
  function clean(text) {
    return text
      .replace(/\[[^\]]*@[^\]]*\]/g, ' ')
      .replace(/(^|[\s(])@[\w:#$%&+?~\/.-]*\w/g, '$1')
      .replace(/\\(?:cite[a-zA-Z]*|ref|eqref|autoref|cref|Cref|label|pageref)\*?(?:\[[^\]]*\])*\{[^}]*\}/g, ' ')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[\^[^\]]+\]/g, '')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/<\/?[A-Za-z][^>\n]*>/g, ' ')
      .replace(/\{[#.][^}]*\}/g, '')
      .replace(/\\(?:le|leq|lt)\b/g, '<').replace(/\\(?:ge|geq|gt)\b/g, '>')
      .replace(/\\[A-Za-z]+\*?(?:\[[^\]]*\])?\{([^}]*)\}/g, '$1')
      .replace(/\\[A-Za-z]+\*?/g, ' ')
      .replace(/\\[,;:! ]/g, ' ')
      .replace(/\$+/g, '')
      .replace(/(\*{1,3}|_{1,3}|~~)(?=\S)|(\S)(\*{1,3}|_{1,3}|~~)(?=[\s.,;:!?)]|$)/g, function (all, a, b) { return b || ''; })
      .replace(/[{}]/g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,;:!?)])/g, '$1')
      .replace(/\(\s*\)/g, '')
      .trim();
  }

  function sentencesOf(us) {
    var out = [];
    us.forEach(function (u) {
      splitSentences(u.text).forEach(function (r) {
        var t = u.text.slice(r[0], r[1]);
        out.push({ unit: u, s: r[0], e: r[1], text: t, toks: Engine.tokenize(t) });
      });
    });
    return out;
  }

  function norm(t) { return t.replace(/\s+/g, ' ').trim(); }

  /* ------------------------------------------------------------------ */
  /* From a diff result to sentence pairs                                */
  /* ------------------------------------------------------------------ */

  function windowFor(res, blk, k, masks) {
    var rows = res.rows, lo = blk.row, hi = blk.lastRow, n, r;
    function plain(ri) {
      var row = rows[ri];
      if (!row || row.region >= 0) return null;
      var a = row.cells[0], b = row.cells[k];
      if (a.line === null || b.line === null) return null;
      return masks[0][a.line];
    }
    // Skip pure non-prose blocks (YAML, code chunks, display math, comments, blanks)
    // unless they sit directly between two consecutive prose lines.
    var hasProse = false;
    for (r = lo; r <= hi; r++) {
      var rca = rows[r].cells[0], rcb = rows[r].cells[k];
      if ((rca && rca.line !== null && masks[0][rca.line]) ||
          (rcb && rcb.line !== null && masks[k][rcb.line])) {
        hasProse = true;
        break;
      }
    }
    if (!hasProse) {
      var pUp = plain(lo - 1), pDn = plain(hi + 1);
      if (!(pUp && !pUp.solo && pDn && !pDn.brk && !pDn.solo)) return null;
    }
    var mk = rows[lo].cells[0].line !== null ? masks[0][rows[lo].cells[0].line] : null;
    if (!(mk && mk.brk)) {
      for (n = 0; n < 40; n++) {
        var up = plain(lo - 1);
        if (!up || up.solo) break;
        lo--;
        if (up.brk) break;
      }
    }
    var last = rows[hi].cells[0].line !== null ? masks[0][rows[hi].cells[0].line] : null;
    if (!(last && last.solo)) {
      for (n = 0; n < 40; n++) {
        var down = plain(hi + 1);
        if (!down || down.brk || down.solo) break;
        hi++;
      }
    }
    var a0 = Infinity, a1 = -1, b0 = Infinity, b1 = -1;
    for (r = lo; r <= hi; r++) {
      var ca = rows[r].cells[0], cb = rows[r].cells[k];
      if (ca && ca.line !== null) { a0 = Math.min(a0, ca.line); a1 = Math.max(a1, ca.line); }
      if (cb && cb.line !== null) { b0 = Math.min(b0, cb.line); b1 = Math.max(b1, cb.line); }
    }
    if (a1 < 0 || b1 < 0) return null;
    return { a0: a0, a1: a1, b0: b0, b1: b1, rows: [lo, hi] };
  }

  function toLines(unit, sent, list) {
    var out = [];
    (list || [[0, sent.e - sent.s]]).forEach(function (sp) {
      mapRange(unit, sent.s + sp[0], sent.s + sp[1]).forEach(function (p) { out.push(p); });
    });
    return out;
  }

  function analyse(res, lang) {
    var masks = res.lines.map(function (lines) { return proseMask(lines, lang); });
    var items = [];
    if (!masks[0] || !Engine) return { items: items, prose: false };
    res.blocks.forEach(function (blk, bi) {
      for (var k = 1; k < res.lines.length; k++) {
        if (blk.sides && blk.sides[k - 1] === false) continue;
        var win = windowFor(res, blk, k, masks);
        if (!win) continue;
        var sa = sentencesOf(units(res.lines[0], masks[0], win.a0, win.a1));
        var sb = sentencesOf(units(res.lines[k], masks[k], win.b0, win.b1));
        if (!sa.length || !sb.length) continue;
        Engine.pairLines(sa.map(function (x) { return x.toks; }), sb.map(function (x) { return x.toks; })).forEach(function (pr) {
          if (pr[0] === null || pr[1] === null) return;
          var A = sa[pr[0]], B = sb[pr[1]];
          if (norm(A.text) === norm(B.text)) return;
          var sim = Engine.lineSim(A.toks, B.toks);
          if (!pr[2] && sim < 0.15) return;          // probably different sentences
          var ca = clean(A.text), cb = clean(B.text);
          if (ca === cb) return;                      // only markup changed
          var rl = rules(A.text, B.text);
          rl.flags.forEach(function (f) {
            f.aLines = f.a.length ? toLines(A.unit, A, f.a) : [];
            f.bLines = f.b.length ? toLines(B.unit, B, f.b) : [];
          });
          var bLines = toLines(B.unit, B), aLines = toLines(A.unit, A);
          items.push({
            id: items.length, block: bi, side: k, sim: sim,
            a: { text: A.text, clean: ca, lines: aLines },
            b: { text: B.text, clean: cb, lines: bLines },
            anchor: { ci: k, line: bLines.length ? bLines[0].line : win.b0 },
            key: ca + '\u241e' + cb,
            rules: rl, model: null, verdict: rl.verdict
          });
        });
      }
    });
    return { items: items, prose: true };
  }

  /* ------------------------------------------------------------------ */
  /* Model readings                                                      */
  /* ------------------------------------------------------------------ */

  // f: old -> new, b: new -> old; each [contradiction, entailment, neutral].
  function modelVerdict(f, b) {
    var c = Math.max(f[0], b[0]);
    if (c >= 0.5 && c > Math.max(f[1], b[1])) return 'flip';
    if (f[1] >= 0.5 && b[1] >= 0.5) return 'same';
    if (b[1] >= 0.5) return 'stronger';     // the new sentence implies the old one, not the reverse
    if (f[1] >= 0.5) return 'weaker';       // the old sentence implies the new one, not the reverse
    return 'changed';
  }

  function pct(x) { return Math.round(x * 100) + '%'; }

  function modelText(m) {
    if (!m) return '';
    var f = m.f, b = m.b;
    switch (m.verdict) {
      case 'flip': return 'Reads the two sentences as contradicting each other (' + pct(Math.max(f[0], b[0])) + ').';
      case 'same': return 'Reads each sentence as implying the other, so the meaning looks the same (' + pct(f[1]) + ' and ' + pct(b[1]) + ').';
      case 'stronger': return 'The new sentence implies the old one, but not the reverse: it claims more (new \u21d2 old ' + pct(b[1]) + ', old \u21d2 new ' + pct(f[1]) + ').';
      case 'weaker': return 'The old sentence implies the new one, but not the reverse: it claims less (old \u21d2 new ' + pct(f[1]) + ', new \u21d2 old ' + pct(b[1]) + ').';
      default: return 'Neither sentence implies the other, so the meaning moved, or the model is unsure (old \u21d2 new ' + pct(f[1]) + ', new \u21d2 old ' + pct(b[1]) + ').';
    }
  }

  function combine(item) {
    var r = item.rules.verdict, m = item.model ? item.model.verdict : null;
    if (r && m) return SEV[m] > SEV[r] ? m : r;
    return r || m || null;
  }

  function applyModel(item, scores) {
    if (!scores) { item.model = null; item.verdict = item.rules.verdict; return; }
    item.model = { f: scores.f, b: scores.b, verdict: modelVerdict(scores.f, scores.b) };
    item.verdict = combine(item);
  }

  /* ------------------------------------------------------------------ */
  /* The model, in a Web Worker (browser only)                           */
  /* ------------------------------------------------------------------ */

  // Runs inside the worker. Kept as a function so it can be shipped as a
  // Blob; it must not refer to anything outside itself.
  function workerMain() {
    var T = null, tok = null, model = null, order = null;
    var CHECK = [
      ['A man is eating pizza', 'A man eats something', 1],
      ['A black race car starts up in front of a crowd of people.', 'A man is driving down a lonely road.', 0]
    ];
    function softmax(row) {
      var mx = -Infinity, i, s = 0, out = [];
      for (i = 0; i < row.length; i++) if (row[i] > mx) mx = row[i];
      for (i = 0; i < row.length; i++) { out.push(Math.exp(row[i] - mx)); s += out[i]; }
      return out.map(function (x) { return x / s; });
    }
    async function score(prem, hyp) {
      var inputs;
      try { inputs = tok(prem, { text_pair: hyp, padding: true, truncation: true }); }
      catch (e) { inputs = tok(prem, { text_pair: hyp, padding: true }); }
      var out = await model(inputs), lg = out.logits, k = lg.dims[1], res = [];
      for (var i = 0; i < lg.dims[0]; i++) {
        var sm = softmax(Array.prototype.slice.call(lg.data, i * k, (i + 1) * k));
        res.push(order.map(function (j) { return sm[j]; }));
      }
      return res;
    }
    function argmax(a) { var b = 0; for (var i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; }
    async function probeWebGPU() {
      if (typeof navigator === 'undefined' || !navigator.gpu || !navigator.gpu.requestAdapter) return null;
      try {
        var adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return null;
        return { fp16: !!(adapter.features && adapter.features.has('shader-f16')) };
      } catch (e) {
        return null;
      }
    }
    self.onmessage = async function (ev) {
      var m = ev.data;
      try {
        if (m.type === 'init') {
          self.postMessage({ type: 'stage', stage: 'library' });
          T = await import(m.lib);
          var env = T.env;
          env.allowLocalModels = false;
          env.allowRemoteModels = true;
          env.remoteHost = m.models;
          env.remotePathTemplate = '{model}/';
          env.useBrowserCache = false;
          env.useWasmCache = false;
          env.fetch = function (url, opts) {
            var u = typeof url === 'string' ? url : (url && url.url) || '';
            if (m.base && u.indexOf(m.base) !== 0) {
              return Promise.reject(new Error('Blocked external model request: ' + u));
            }
            return fetch(url, opts);
          };
          if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
            env.backends.onnx.wasm.wasmPaths = m.wasmPaths;
            env.backends.onnx.wasm.numThreads = m.threads || 1;
            env.backends.onnx.wasm.proxy = false;
          }
          var seen = {};
          var progress = function (p) {
            if (!p || p.status !== 'progress' || !p.file) return;
            seen[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
            var loaded = 0, total = 0;
            Object.keys(seen).forEach(function (f) { loaded += seen[f].loaded; total += seen[f].total; });
            self.postMessage({ type: 'progress', loaded: loaded, total: total });
          };
          self.postMessage({ type: 'stage', stage: 'tokenizer' });
          tok = await T.AutoTokenizer.from_pretrained(m.model, { progress_callback: progress });
          var dtypes = Array.isArray(m.dtypes) && m.dtypes.length ? m.dtypes : [m.dtype || 'q8'];
          var gpu = await probeWebGPU();
          var attempts = [];
          if (gpu) {
            if (gpu.fp16 && dtypes.indexOf('fp16') >= 0) attempts.push({ device: 'webgpu', dtype: 'fp16' });
            if (dtypes.indexOf('q4') >= 0) attempts.push({ device: 'webgpu', dtype: 'q4' });
            if (dtypes.indexOf('fp32') >= 0) attempts.push({ device: 'webgpu', dtype: 'fp32' });
          }
          attempts.push({ device: 'wasm', dtype: dtypes.indexOf('q8') >= 0 ? 'q8' : dtypes[dtypes.length - 1] });

          var loadedDev = 'wasm', loadedDtype = 'q8', lastGot = null, passed = false, lastErr = null;
          for (var ai = 0; ai < attempts.length; ai++) {
            var cand = attempts[ai];
            try {
              self.postMessage({ type: 'stage', stage: 'model' });
              model = await T.AutoModelForSequenceClassification.from_pretrained(
                m.model, { dtype: cand.dtype, device: cand.device, progress_callback: progress }
              );
              var id2 = (model.config && model.config.id2label) || {};
              order = ['contradiction', 'entailment', 'neutral'].map(function (name) {
                var hit = -1;
                Object.keys(id2).forEach(function (k) { if (String(id2[k]).toLowerCase() === name) hit = +k; });
                return hit;
              });
              if (order.indexOf(-1) >= 0) throw new Error('the model\u2019s labels are not contradiction, entailment and neutral');
              self.postMessage({ type: 'stage', stage: 'check' });
              var got = await score(CHECK.map(function (c) { return c[0]; }), CHECK.map(function (c) { return c[1]; }));
              var ok = got.every(function (p, i) { return argmax(p) === CHECK[i][2]; });
              lastGot = got;
              if (ok) {
                loadedDev = cand.device; loadedDtype = cand.dtype; passed = true; break;
              }
              if (ai < attempts.length - 1) {
                try { if (model && model.dispose) await model.dispose(); } catch (de) { /* ignore */ }
                model = null;
              }
            } catch (err) {
              lastErr = err;
              try { if (model && model.dispose) await model.dispose(); } catch (de2) { /* ignore */ }
              model = null;
              if (ai === attempts.length - 1) throw err;
            }
          }
          if (!passed && !lastGot && lastErr) throw lastErr;
          self.postMessage({ type: 'ready', ok: passed, check: lastGot, device: loadedDev, dtype: loadedDtype });
        } else if (m.type === 'score') {
          var items = m.items, size = m.batch || 4;
          for (var i = 0; i < items.length; i += size) {
            var chunk = items.slice(i, i + size), prem = [], hyp = [];
            chunk.forEach(function (it) { prem.push(it.a, it.b); hyp.push(it.b, it.a); });
            var probs = await score(prem, hyp);
            self.postMessage({ type: 'scores', job: m.job, results: chunk.map(function (it, j) {
              return { key: it.key, f: probs[2 * j], b: probs[2 * j + 1] };
            }) });
          }
          self.postMessage({ type: 'done', job: m.job });
        }
      } catch (e) {
        self.postMessage({ type: 'error', job: m.job, message: String((e && e.message) || e) });
      }
    };
  }

  var MODELS = {};

  // One controller per base URL, shared by every widget on the page, so
  // switching commits never reloads the model.
  function Controller(base, opts) {
    this.base = base;
    this.opts = opts || {};
    this.state = 'idle';          // idle, loading, ready, failed, error
    this.message = '';
    this.progress = 0;
    this.stage = '';              // library, tokenizer, model, check: the step loading is on
    this.device = '';             // 'webgpu' or 'wasm' once ready
    this.cache = new Map();       // key -> { f, b }
    this.pending = new Map();     // key -> { key, a, b }
    this.sent = new Set();
    this.listeners = new Set();
    this.worker = null;
    this.job = 0;
    this.busy = false;
    this.done = 0;
  }

  Controller.prototype.emit = function () {
    var self = this;
    this.listeners.forEach(function (fn) { try { fn(self); } catch (e) { /* a listener failing must not stop the rest */ } });
  };

  Controller.prototype.subscribe = function (fn) {
    var self = this;
    this.listeners.add(fn);
    return function () { self.listeners.delete(fn); };
  };

  Controller.prototype.load = function () {
    if (this.state !== 'idle') return;
    var self = this;
    this.state = 'loading'; this.progress = 0; this.stage = 'worker'; this.emit();
    try {
      var abs = new URL(this.base, (typeof document !== 'undefined' && document.baseURI) || self.location.href).href;
      var src = '(' + (this.opts.workerMain || workerMain).toString() + ')();';
      var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.worker = new Worker(url, { type: 'module' });
      this.worker.onmessage = function (ev) { self.onMessage(ev.data); };
      this.worker.onerror = function (ev) { self.fail('error', (ev && ev.message) || 'the model worker stopped'); };
      var threads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated && navigator.hardwareConcurrency
        ? Math.min(4, navigator.hardwareConcurrency) : 1;
      this.worker.postMessage({ type: 'init', base: abs, lib: abs + 'lib/transformers.min.js', models: abs + 'models/',
        // named files, so the loader can be served as .js (Transformers.js v4 uses asyncify)
        wasmPaths: { mjs: abs + 'lib/ort-wasm-simd-threaded.asyncify.js', wasm: abs + 'lib/ort-wasm-simd-threaded.asyncify.wasm' },
        model: this.opts.model || 'nli-deberta-v3-xsmall', dtype: this.opts.dtype || 'q8',
        dtypes: Array.isArray(this.opts.dtypes) ? this.opts.dtypes : (this.opts.dtypes ? [this.opts.dtypes] : ['q8']),
        threads: threads });
    } catch (e) {
      this.fail('error', String((e && e.message) || e));
    }
  };

  Controller.prototype.fail = function (state, msg) {
    this.state = state; this.message = msg || '';
    this.busy = false;
    if (this.worker) { try { this.worker.terminate(); } catch (e) { /* already gone */ } }
    this.worker = null;
    this.emit();
  };

  Controller.prototype.onMessage = function (m) {
    if (m.type === 'stage') {
      this.stage = m.stage;
      this.emit();
    } else if (m.type === 'progress') {
      this.progress = m.total ? m.loaded / m.total : 0;
      this.emit();
    } else if (m.type === 'ready') {
      if (!m.ok) { this.fail('failed', 'The model did not pass its self-check, so its readings are hidden.'); return; }
      this.state = 'ready'; this.progress = 1; this.device = m.device || ''; this.emit();
      this.flush();
    } else if (m.type === 'scores') {
      var self = this, keys = [];
      m.results.forEach(function (r) {
        self.cache.set(r.key, { f: r.f, b: r.b });
        self.sent.delete(r.key);
        keys.push(r.key);
      });
      this.done += keys.length;
      this.emit();
    } else if (m.type === 'done') {
      this.busy = false;
      this.flush();
      this.emit();
    } else if (m.type === 'error') {
      this.fail('error', m.message);
    }
  };

  Controller.prototype.request = function (items) {
    var self = this;
    items.forEach(function (it) {
      if (self.cache.has(it.key) || self.sent.has(it.key) || self.pending.has(it.key)) return;
      self.pending.set(it.key, { key: it.key, a: it.a.clean.slice(0, 600), b: it.b.clean.slice(0, 600) });
    });
    if (this.state === 'idle') this.load();
    else this.flush();
  };

  Controller.prototype.flush = function () {
    if (this.state !== 'ready' || this.busy || !this.pending.size) return;
    var batch = [], self = this;
    this.pending.forEach(function (v, k) { batch.push(v); self.sent.add(k); });
    this.pending.clear();
    this.busy = true;
    this.worker.postMessage({ type: 'score', job: ++this.job, items: batch, batch: 4 });
  };

  Controller.prototype.waiting = function () { return this.pending.size + this.sent.size; };

  function model(base, opts) {
    if (!MODELS[base]) MODELS[base] = new Controller(base, opts);
    return MODELS[base];
  }

  return {
    rules: rules,
    scan: scan,
    proseMask: proseMask,
    splitSentences: splitSentences,
    clean: clean,
    analyse: analyse,
    modelVerdict: modelVerdict,
    modelText: modelText,
    applyModel: applyModel,
    combine: combine,
    model: model,
    SEV: SEV,
    LABEL: LABEL,
    ICON: ICON,
    TO_CHECK: TO_CHECK,
    _internal: { units: units, mapRange: mapRange, workerMain: workerMain, Controller: Controller, models: MODELS }
  };
});
