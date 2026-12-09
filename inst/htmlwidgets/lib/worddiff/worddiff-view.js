/*
 * worddiff view: renders a diff computed by WorddiffEngine.
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * Worddiff.render(el, payload, { emit }) draws into el and returns a
 * handle with update(payload) and destroy().
 */
(function (root) {
  'use strict';
  var Engine = root.WorddiffEngine, HL = root.WorddiffHighlight, Meaning = root.WorddiffMeaning, Risk = root.WorddiffRisk, Quarto = root.WorddiffQuarto;

  var PREF_KEY = 'worddiff:prefs:v1';
  function loadPrefs() { try { return JSON.parse(root.localStorage.getItem(PREF_KEY)) || {}; } catch (e) { return {}; } }
  function savePrefs(p) { try { root.localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* storage may be unavailable */ } }

  var PROSE = { quarto: 1, markdown: 1, latex: 1, text: 1 };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;';
    });
  }

  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* Merge syntax spans, diff marks and extra layers into HTML for one line.
     Each layer is a sorted list of non-overlapping [start, end, class]. */
  function lineHtml(text, syn, marks, markCls, layers) {
    if (!text.length) return '<span class="wd-empty">' + String.fromCharCode(0x200b) + '</span>';
    var cuts = [0, text.length], i, L;
    syn = syn || []; marks = marks || []; layers = layers || [];
    for (i = 0; i < syn.length; i++) cuts.push(syn[i][0], syn[i][1]);
    for (i = 0; i < marks.length; i++) cuts.push(marks[i][0], marks[i][1]);
    for (L = 0; L < layers.length; L++) for (i = 0; i < layers[L].length; i++) cuts.push(layers[L][i][0], layers[L][i][1]);
    cuts = cuts.filter(function (c) { return c >= 0 && c <= text.length; })
      .sort(function (a, b) { return a - b; })
      .filter(function (c, k, arr) { return k === 0 || c !== arr[k - 1]; });
    var out = '', si = 0, mi = 0, lp = layers.map(function () { return 0; });
    for (i = 0; i < cuts.length - 1; i++) {
      var s = cuts[i], e = cuts[i + 1];
      while (si < syn.length && syn[si][1] <= s) si++;
      while (mi < marks.length && marks[mi][1] <= s) mi++;
      var cls = [];
      if (si < syn.length && syn[si][0] <= s && syn[si][1] >= e) cls.push('t-' + syn[si][2]);
      if (mi < marks.length && marks[mi][0] <= s && marks[mi][1] >= e) {
        cls.push(markCls);
        if (marks[mi][0] === s) cls.push('ms');
        if (marks[mi][1] === e) cls.push('me');
      }
      for (L = 0; L < layers.length; L++) {
        var ly = layers[L];
        while (lp[L] < ly.length && ly[lp[L]][1] <= s) lp[L]++;
        if (lp[L] < ly.length && ly[lp[L]][0] <= s && ly[lp[L]][1] >= e) cls.push(ly[lp[L]][2]);
      }
      var t = esc(text.slice(s, e));
      out += cls.length ? '<span class="' + cls.join(' ') + '">' + t + '</span>' : t;
    }
    return out;
  }

  var SR = { 'k-old': 'changed from: ', 'k-new': 'changed to: ', 'k-del': 'removed: ', 'k-ins': 'added: ' };

  // Every widget on the page, and the one the reader last clicked or focused.
  // Keyboard shortcuts go to a single widget, so a vignette or Quarto
  // document with several diffs does not move them all at once.
  var INSTANCES = [];
  var ACTIVE = null;

  function visible(r) { return r.offsetParent !== null; }

  function keyOwner(target) {
    var inside = target && target.closest ? target.closest('.wd-root') : null;
    if (inside) return inside;
    var shown = INSTANCES.filter(visible);
    if (shown.length === 1) return shown[0];
    return ACTIVE && visible(ACTIVE) ? ACTIVE : null;
  }

  function render(el, payload, hooks) {
    hooks = hooks || {};
    var emit = hooks.emit || function () {};
    var prefs = loadPrefs();
    var state = {};
    var keptByScope = Object.create(null);
    var root = document.createElement('div');
    root.className = 'wd-root';
    root.tabIndex = 0;
    root.setAttribute('role', 'region');
    el.innerHTML = '';
    el.appendChild(root);
    INSTANCES.push(root);
    function claim() { ACTIVE = root; }
    root.addEventListener('pointerdown', claim);
    root.addEventListener('focusin', claim);

    function prose() { return !!PROSE[state.lang]; }

    function setup(p) {
      var prevFile = payload && payload.filename;
      var keepPos = state.pendingPos && prevFile === p.filename ? state.pendingPos : null;
      state.pendingPos = null;
      payload = p;
      var o = p.options || {};
      state.mode = p.mode === 'three' ? 'three' : 'two';
      state.lang = p.lang || HL.langFromFilename(p.filename);
      state.view = state.mode === 'three' ? 'split' : (o.view || prefs.view || 'split');
      var wrapPref = prose() ? prefs.wrapProse : prefs.wrapCode;
      state.wrap = o.wrap !== undefined && o.wrap !== null ? !!o.wrap : (wrapPref !== undefined ? wrapPref : prose());
      state.ignoreWs = !!o.ignoreWhitespace;
      state.hideCosmetic = prefs.hideCosmetic === true;
      state.outlineOn = prefs.outline !== false;
      state.imgView = prefs.imgView || 'side';
      state.imgSplit = 50;
      state.figModalRi = null;
      state.figModalView = prefs.imgView || 'side';
      state.figModalSplit = 50;
      state.riskFilter = 'all';
      state.theme = o.theme && o.theme !== 'auto' ? o.theme : (prefs.theme || 'auto');
      state.cb = prefs.cb !== undefined ? prefs.cb : !!o.colourBlind;
      state.cur = -1;
      state.meanOn = prefs.meaning !== false && o.meaning !== false;
      state.mcur = -1;
      state.rcur = -1;
      state.mpop = null;
      compute();
      draw(!!keepPos);
      if (keepPos && state.scroll) {
        state.scroll.scrollTop = keepPos.top;
        if (state.res.blocks.length) {
          markCur(Math.min(keepPos.cur, state.res.blocks.length - 1));
        }
      }
      emitReviewState();
    }

    function emitReviewState() {
      if (!hooks.shiny || state.mode !== 'two' || !payload || !payload.filename || !state.res) return;
      var blks = state.res.blocks || [], cosm = cosmeticCount(), subst = blks.length - cosm;
      var keptAll = 0, keptSubst = 0;
      blks.forEach(function (b, i) {
        if (isKept(i)) { keptAll++; if (!b.cosmetic) keptSubst++; }
      });
      var risks = state.risk && state.risk.items ? state.risk.items.map(function (it) {
        return { line: it.line, kind: it.kind, severity: it.severity, title: it.title, detail: it.detail };
      }) : [];
      emit('review_state', {
        file: payload.filename,
        base: payload.panes && payload.panes[0] ? payload.panes[0].ref : null,
        compare: payload.panes && payload.panes[1] ? payload.panes[1].ref : null,
        totalBlocks: blks.length,
        substantiveBlocks: subst > 0 ? subst : blks.length,
        cosmeticBlocks: cosm,
        movedPairs: moveCount(),
        keptCount: subst > 0 ? keptSubst : keptAll,
        keptAll: keptAll,
        meaningToCheck: state.mean ? state.mean.toCheck.length : 0,
        risks: risks
      });
    }

    function keepScope() {
      var ref0 = payload && payload.panes && payload.panes[0] ? (payload.panes[0].ref || payload.panes[0].label || '') : '';
      return (payload && payload.filename || '') + '\u241f' + ref0;
    }

    function keptMap() {
      var k = keepScope();
      if (!keptByScope[k]) keptByScope[k] = Object.create(null);
      return keptByScope[k];
    }

    function computeBlockKeys() {
      var seen = Object.create(null), res = state.res, keys = [];
      if (!res || !res.blocks || state.mode !== 'two') return keys;
      res.blocks.forEach(function (blk) {
        var a = res.lines[0].slice(blk.aStart, blk.aEnd).join('\n');
        var b = res.lines[1].slice(blk.bStart, blk.bEnd).join('\n');
        var sig = a + '\u241e' + b;
        var n = seen[sig] || 0;
        seen[sig] = n + 1;
        keys.push(sig + '\u241e' + n);
      });
      return keys;
    }

    function isKept(bi) {
      if (state.mode !== 'two' || !state.blockKeys || bi < 0 || bi >= state.blockKeys.length) return false;
      return !!keptMap()[state.blockKeys[bi]];
    }

    function keptCount() {
      if (state.mode !== 'two' || !state.blockKeys) return 0;
      var m = keptMap(), n = 0;
      state.blockKeys.forEach(function (k) { if (m[k]) n++; });
      return n;
    }

    function isHiddenBlock(bi) {
      return !!(state.mode === 'two' && state.hideCosmetic && state.res && state.res.blocks[bi] && state.res.blocks[bi].cosmetic);
    }

    function visibleBlocks() {
      var out = [];
      if (!state.res || !state.res.blocks) return out;
      state.res.blocks.forEach(function (blk, i) { if (!isHiddenBlock(i)) out.push(i); });
      return out;
    }

    function cosmeticCount() {
      if (state.mode !== 'two' || !state.res || !state.res.blocks) return 0;
      return state.res.blocks.filter(function (b) { return !!b.cosmetic; }).length;
    }

    function moveCount() {
      if (state.mode !== 'two' || !state.res || !state.res.blocks) return 0;
      return state.res.blocks.filter(function (b) { return b.move && b.move.role === 'to'; }).length;
    }

    function isImageDiff() {
      return !!(state.mode === 'two' && payload && payload.panes && payload.panes.length >= 2 &&
        (payload.panes[0].image || payload.panes[1].image));
    }

    function fmtBytes(b) {
      if (!b || isNaN(b)) return '';
      if (b < 1024) return b + ' B';
      if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
      return (b / 1048576).toFixed(2) + ' MB';
    }

    function fmtDelta(d) {
      if (d > 0) return '<span class="wd-plus">+' + fmtInt(d) + '</span>';
      if (d < 0) return '<span class="wd-minus">\u2212' + fmtInt(-d) + '</span>';
      return '\u00b10';
    }

    function canUndoDisk() {
      return !!(hooks.shiny && state.mode === 'two' && payload && payload.panes && payload.panes[1] &&
        payload.panes[1].ref === 'WORKTREE' && payload.panes[1].editable !== false &&
        state.res && !state.res.absent[0]);
    }

    function compute() {
      var panes = payload.panes;
      var texts = state.mode === 'three'
        ? { base: panes[1].text, sides: [panes[0].text, panes[2].text] }
        : { base: panes[0].text, sides: [panes[1].text] };
      state.res = Engine.compute(texts, { ignoreWhitespace: state.ignoreWs, maxLineLength: (payload.options || {}).maxLineLength || 20000 });
      state.blockKeys = computeBlockKeys();
      state.syn = state.res.lines.map(function (lines) { return HL.highlightLines(lines, state.lang); });
      // display order -> result cell index
      state.order = state.mode === 'three' ? [1, 0, 2] : [0, 1];
      // display order -> payload pane index
      state.paneOf = state.mode === 'three' ? [0, 1, 2] : [0, 1];
      state.risk = Risk ? Risk.analyse(state.res, state.lang, payload.bib, payload.assets) : null;
      state.outline = Quarto && state.mode === 'two' ? Quarto.extractSections(state.res, state.lang, state.risk) : null;
      state.proseWords = Quarto && state.mode === 'two'
        ? [Quarto.proseWordCount(state.res.lines[0], state.lang), Quarto.proseWordCount(state.res.lines[1], state.lang)]
        : null;
      analyseMeaning();
    }

    function persist() {
      if (prose()) prefs.wrapProse = state.wrap; else prefs.wrapCode = state.wrap;
      if (state.mode === 'two') prefs.view = state.view;
      prefs.theme = state.theme; prefs.cb = state.cb; prefs.hideCosmetic = state.hideCosmetic;
      prefs.outline = state.outlineOn; prefs.imgView = state.imgView;
      savePrefs(prefs);
    }

    function themeClass() {
      var t = state.theme;
      if (t === 'auto') {
        var dark = root.ownerDocument.defaultView.matchMedia && root.ownerDocument.defaultView.matchMedia('(prefers-color-scheme: dark)').matches;
        t = dark ? 'dark' : 'light';
      }
      return 'wd-theme-' + t;
    }

    /* ---------------- toolbar ---------------- */

    function btn(id, label, pressed, title, extra) {
      return '<button type="button" class="wd-btn' + (extra ? ' ' + extra : '') + '" data-act="' + id + '"' +
        (pressed !== null ? ' aria-pressed="' + (pressed ? 'true' : 'false') + '"' : '') +
        ' title="' + esc(title) + '">' + label + '</button>';
    }

    function toolbarHtml() {
      var h = '<div class="wd-toolbar" role="toolbar" aria-label="Diff view options">';
      if (isImageDiff()) {
        var bothImg = !!(payload.panes[0].image && payload.panes[1].image);
        h += '<div class="wd-seg" role="group" aria-label="Image layout">' +
          btn('img-side', 'Side by side', state.imgView !== 'swipe' || !bothImg, 'Show both images side by side') +
          (bothImg ? btn('img-swipe', 'Swipe', state.imgView === 'swipe', 'Drag slider to compare images') : '') + '</div>';
        h += '<div class="wd-tools">' +
          btn('swap', 'Swap', null, 'Swap the two sides (s)') +
          btn('theme', state.theme === 'auto' ? 'Auto' : state.theme === 'dark' ? 'Dark' : 'Light', null, 'Theme: auto, light or dark (d)') +
          '</div></div>';
        return h;
      }
      if (state.mode === 'two') {
        h += '<div class="wd-seg" role="group" aria-label="Layout">' +
          btn('view-split', 'Split', state.view === 'split', 'Side by side (u)') +
          btn('view-unified', 'Unified', state.view === 'unified', 'One column (u)') +
          btn('view-track', 'Track changes', state.view === 'track', 'Inline deletions and insertions (u)') + '</div>';
      } else {
        h += '<div class="wd-legend"><span class="wd-chip wd-chip-ins"></span>changed from Base' +
          '<span class="wd-chip wd-chip-conf"></span>conflict</div>';
      }
      h += '<div class="wd-tools">' +
        (state.mode === 'two' ? btn('swap', 'Swap', null, 'Swap the two sides (s)') : '') +
        meaningBtn() +
        riskBtn() +
        outlineBtn() +
        cosmeticBtn() +
        btn('wrap', 'Wrap', state.wrap, 'Wrap long lines (w)') +
        btn('ws', 'Ignore spaces', state.ignoreWs, 'Ignore whitespace changes (i)') +
        btn('cb', 'Colour-blind', state.cb, 'Blue and orange instead of green and red (c)') +
        btn('theme', state.theme === 'auto' ? 'Auto' : state.theme === 'dark' ? 'Dark' : 'Light', null, 'Theme: auto, light or dark (d)') +
        '</div><div class="wd-nav">' +
        btn('prev', '\u2191', null, 'Previous change (p)', 'wd-icon') +
        '<span class="wd-pos" aria-live="polite"></span>' +
        btn('next', '\u2193', null, 'Next change (n)', 'wd-icon') +
        btn('help', '?', null, 'Keyboard shortcuts (?)', 'wd-icon') +
        '</div></div>';
      return h;
    }

    /* ---------------- history strip ---------------- */

    function historyHtml() {
      var hist = payload.history;
      if (!hist || !hist.commits || !hist.commits.length || state.mode !== 'two') return '';
      var items = hist.commits.slice().reverse();          // oldest first
      if (hist.worktree) items.push({ ref: 'WORKTREE', short: 'now', subject: 'Working tree', date: '', author: '', lines: 0 });
      state.histItems = items;
      var n = items.length;
      var h = '<div class="wd-history" aria-label="File history: drag B or C, or click a dot">' +
        '<span class="wd-hist-label">History</span><div class="wd-track">';
      items.forEach(function (it, i) {
        var x = n === 1 ? 50 : (i / (n - 1)) * 100;
        var r = Math.min(7, 3 + Math.sqrt(it.lines || 0) / 2);
        var aiTag = it.ai ? (it.ai === 'AI' ? 'AI commit' : 'AI (' + it.ai + ')') : '';
        var tip = [it.short, it.date, it.subject, it.author, aiTag].filter(Boolean).join(' \u00b7 ');
        var cls = 'wd-dot' + (it.ref === hist.base ? ' is-base' : '') + (it.ref === hist.compare ? ' is-compare' : '') + (it.ref === 'WORKTREE' ? ' is-wt' : '') + (it.ai ? ' is-ai' : '');
        h += '<button type="button" class="' + cls + '" data-i="' + i + '" style="left:' + x.toFixed(3) + '%;width:' + (2 * r) + 'px;height:' + (2 * r) + 'px" aria-label="' + esc(tip) + '"></button>';
      });
      var bi = indexOfRef(items, hist.base), ci = indexOfRef(items, hist.compare);
      if (bi >= 0) h += '<div class="wd-handle wd-h-base" data-side="base" style="left:' + pos(bi, n) + '%" title="Base (left pane): drag, or press [ and ]">B</div>';
      if (ci >= 0) h += '<div class="wd-handle wd-h-compare" data-side="compare" style="left:' + pos(ci, n) + '%" title="Compare (right pane): drag, or press { and }">C</div>';
      h += '</div></div>';
      return h;
    }
    function pos(i, n) { return n === 1 ? 50 : (i / (n - 1)) * 100; }
    function indexOfRef(items, ref) { for (var i = 0; i < items.length; i++) if (items[i].ref === ref) return i; return -1; }

    function pick(side, i) {
      var items = state.histItems; if (!items || i < 0 || i >= items.length) return;
      emit('pick', { side: side, ref: items[i].ref, nonce: Date.now() });
    }

    function stepHistory(side, dir) {
      var hist = payload.history; if (!hist || !state.histItems) return;
      var i = indexOfRef(state.histItems, side === 'base' ? hist.base : hist.compare);
      if (i < 0) return;
      pick(side, Math.max(0, Math.min(state.histItems.length - 1, i + dir)));
    }

    function histTipHtml(it) {
      var hist = payload.history || {};
      var isWt = it.ref === 'WORKTREE';
      var refLabel = isWt ? 'Working tree' : (it.short || it.ref || '');
      var roles = '';
      if (it.ref === hist.base) roles += '<span class="wd-htip-role is-base">Base</span>';
      if (it.ref === hist.compare) roles += '<span class="wd-htip-role is-compare">Compare</span>';
      var head = '<div class="wd-htip-head">' +
        '<span class="wd-htip-ref' + (isWt ? ' is-wt' : '') + '">' + esc(refLabel) + '</span>' +
        aiBadge(it.ai) + roles +
        (it.date ? '<span class="wd-htip-date">' + esc(it.date) + '</span>' : '') +
        '</div>';
      var subj = isWt && it.subject === 'Working tree' ? '' : (it.subject || '');
      var body = subj ? '<div class="wd-htip-subj">' + esc(subj) + '</div>' : '';
      var foot = '<div class="wd-htip-foot">' +
        (it.author ? '<span class="wd-htip-author">' + esc(it.author) + '</span>' : '') +
        '<span class="wd-htip-hint">Click: Base \u00b7 Shift+click: Compare</span>' +
        '</div>';
      return head + body + foot;
    }

    function showHistTip(dot) {
      var idx = +dot.getAttribute('data-i');
      if (!state.histItems || isNaN(idx) || idx < 0 || idx >= state.histItems.length) return;
      var tip = root.querySelector('.wd-htip');
      if (!tip) return;
      if (state.htipIdx !== idx || tip.hidden) {
        tip.innerHTML = histTipHtml(state.histItems[idx]);
        tip.hidden = false;
        state.htipIdx = idx;
      }
      var dr = dot.getBoundingClientRect(), br = root.getBoundingClientRect();
      var cx = (dr.left + dr.right) / 2 - br.left;
      var w = tip.offsetWidth;
      var pad = 8;
      var maxLeft = Math.max(pad, root.clientWidth - w - pad);
      var left = Math.max(pad, Math.min(cx - w / 2, maxLeft));
      var top = dr.bottom - br.top + 8;
      tip.style.left = Math.round(left) + 'px';
      tip.style.top = Math.round(top) + 'px';
      var arrowX = Math.max(10, Math.min(w - 10, cx - left));
      tip.style.setProperty('--wd-htip-x', Math.round(arrowX) + 'px');
    }

    function hideHistTip() {
      state.htipIdx = -1;
      var tip = root.querySelector('.wd-htip');
      if (tip) tip.hidden = true;
    }

    /* ---------------- headers ---------------- */

    function aiBadge(ai) {
      if (!ai) return '';
      var label = ai === 'AI' ? 'AI' : 'AI \u00b7 ' + ai;
      return '<span class="wd-ai-badge" title="' + esc('Commit authored or co-authored by ' + ai) + '">' + esc(label) + '</span>';
    }

    function headHtml() {
      var panes = payload.panes, h = '';
      if (state.view === 'split') {
        h += '<div class="wd-head wd-grid-' + state.order.length + '">';
        state.order.forEach(function (ci, d) {
          var p = panes[state.paneOf[d]], absent = state.res.absent[ci];
          h += '<div class="wd-hcell">' + (state.mode === 'three' ? '<span class="wd-role">' + ['Mine', 'Base', 'Theirs'][d] + '</span>' : '') +
            '<span class="wd-hlabel">' + esc(p.label || '') + '</span>' + aiBadge(p.ai) +
            (p.sublabel ? '<span class="wd-hsub">' + esc(p.sublabel) + '</span>' : '') +
            (absent ? '<span class="wd-hsub wd-absent">file not present</span>' : '') + '</div>';
        });
        h += '</div>';
      } else {
        var a = panes[0], b = panes[1];
        h += '<div class="wd-head wd-head-one"><div class="wd-hcell">' +
          '<span class="wd-hlabel">' + esc(a.label || '') + '</span>' + aiBadge(a.ai) + '<span class="wd-arrow">\u2192</span>' +
          '<span class="wd-hlabel">' + esc(b.label || '') + '</span>' + aiBadge(b.ai) +
          (b.sublabel ? '<span class="wd-hsub">' + esc(b.sublabel) + '</span>' : '') + '</div></div>';
      }
      return h;
    }

    /* ---------------- rows ---------------- */

    function cellClass(kind, ci) {
      if (kind === 'filler') return 'k-fill';
      if (kind === 'ins') return 'k-ins';
      if (kind === 'del') return 'k-del';
      if (kind === 'change') return ci === 0 ? 'k-old' : 'k-new';
      return '';
    }

    function codeCell(ci, cell, extraCls) {
      var kc = cellClass(cell.kind, ci);
      if (cell.line === null) return '<div class="wd-n"></div><div class="wd-c k-fill" aria-hidden="true"></div>';
      var text = state.res.lines[ci][cell.line];
      var marks = cell.marks || null;
      var html = lineHtml(text, state.syn[ci][cell.line], marks, ci === 0 ? 'm-del' : 'm-ins', layersFor(ci, cell.line));
      var sr = SR[kc] ? '<span class="wd-sr">' + SR[kc] + '</span>' : '';
      return '<div class="wd-n">' + (ci > 0 ? mslot(ci, cell.line) : '') + (cell.line + 1) + '</div><div class="wd-c ' + kc + (extraCls || '') +
        '" data-ci="' + ci + '" data-l="' + cell.line + '">' + sr + html + '</div>';
    }

    function blockActionsHtml(bi) {
      if (state.mode !== 'two' || isHiddenBlock(bi)) return '';
      var kept = isKept(bi);
      var h = '<div class="wd-bact' + (kept ? ' has-kept' : '') + '" data-b="' + bi + '">';
      h += '<button type="button" class="wd-bbtn wd-bkeep' + (kept ? ' is-kept' : '') +
        '" data-act="keep-block" data-bi="' + bi + '" aria-pressed="' + (kept ? 'true' : 'false') +
        '" title="' + (kept ? 'Unmark kept (a)' : 'Keep this change (a)') + '">' +
        (kept ? '\u2713 Kept' : 'Keep') + '</button>';
      if (canUndoDisk()) {
        var lbl = state.res.absent[1] ? 'Restore file' : 'Undo';
        var tip = state.res.absent[1] ? 'Restore this deleted file on disk (x)' : 'Undo this change on disk (x)';
        h += '<button type="button" class="wd-bbtn wd-bundo" data-act="undo-block" data-bi="' + bi +
          '" title="' + tip + '">' + lbl + '</button>';
      }
      return h + '</div>';
    }

    function rowAttrs(row, idx) {
      var cls = 'wd-row';
      var b = row.region;
      if (b >= 0) {
        cls += ' wd-inblk';
        if (state.res.blocks[b].row === idx) cls += ' wd-bstart';
        if (row.conflict) cls += ' wd-conflict';
        if (isHiddenBlock(b)) cls += ' wd-cosm-hide';
        else {
          if (state.res.blocks[b].move) cls += ' wd-moved';
          if (isKept(b)) cls += ' wd-kept';
        }
      }
      return ' class="' + cls + '"' + (b >= 0 ? ' data-b="' + b + '"' : '');
    }

    function riskBannerHtml(bi) {
      if (isHiddenBlock(bi)) return '';
      var parts = [];
      var blk = state.res && state.res.blocks[bi];
      if (blk && blk.move) {
        var mv = blk.move;
        var arrow = mv.role === 'from' ? '\u2198' : '\u2197';
        var label = (mv.role === 'from' ? 'Moved to line ' : 'Moved from line ') + mv.peerLine + (mv.exact ? '' : ' (edited)');
        parts.push('<button type="button" class="wd-mchip" data-act="goto-block" data-bi="' + mv.peer +
          '" title="Jump to matching moved block"><span class="wd-mchip-ico" aria-hidden="true">' + arrow + '</span>' + esc(label) + '</button>');
      }
      var R = state.risk;
      if (R && R.byBlock && R.byBlock[bi]) {
        R.byBlock[bi].forEach(function (it) {
          var icon = it.severity === 'high' ? '!' : '\u26a0';
          var actName = (it.math && Quarto && Quarto.renderMathHtml) ? 'math-preview'
            : it.figure ? 'figure-preview' : 'rpanel-open';
          var tip = it.figure ? (it.detail + ' \u00b7 Click to compare image') : it.detail;
          parts.push('<button type="button" class="wd-rchip is-' + it.severity + '" data-act="' + actName + '" data-ri="' + it.id +
            '" title="' + esc(tip) + '"><span class="wd-ricon" aria-hidden="true">' + icon + '</span>' + esc(it.title) + '</button>');
        });
      }
      if (!parts.length) return '';
      return '<div class="wd-rbanner" data-b="' + bi + '">' + parts.join('') + '</div>';
    }

    function splitRows() {
      var res = state.res, out = [];
      res.rows.forEach(function (row, idx) {
        var b = row.region, isStart = b >= 0 && res.blocks[b].row === idx;
        if (isStart) { var rb = riskBannerHtml(b); if (rb) out.push(rb); }
        var h = '<div' + rowAttrs(row, idx) + '>';
        state.order.forEach(function (ci) { h += codeCell(ci, row.cells[ci]); });
        if (isStart) h += blockActionsHtml(b);
        out.push(h + '</div>');
      });
      return out.join('');
    }

    function unifiedRows() {
      var res = state.res, out = [], i = 0, rows = res.rows;
      while (i < rows.length) {
        var row = rows[i];
        if (row.region < 0) {
          var c0 = row.cells[0], c1 = row.cells[1];
          out.push('<div class="wd-row u"><div class="wd-n">' + (c0.line + 1) + '</div><div class="wd-n">' + mslot(1, c1.line) + (c1.line + 1) +
            '</div><div class="wd-c" data-ci="1" data-l="' + c1.line + '">' + lineHtml(res.lines[1][c1.line], state.syn[1][c1.line], null, null, layersFor(1, c1.line)) + '</div></div>');
          i++; continue;
        }
        var b = row.region, j = i, olds = [], news = [], first = true;
        function flush() {
          olds.forEach(function (c) { line(c, 0); });
          news.forEach(function (c) { line(c, 1); });
          olds = []; news = [];
        }
        function context(r) {
          var a0 = r.cells[0], a1 = r.cells[1];
          var isStart = first;
          if (isStart) { var rb = riskBannerHtml(b); if (rb) out.push(rb); }
          var extra = isHiddenBlock(b) ? ' wd-cosm-hide' : ((res.blocks[b].move ? ' wd-moved' : '') + (isKept(b) ? ' wd-kept' : ''));
          out.push('<div class="wd-row u wd-inblk' + (isStart ? ' wd-bstart' : '') + extra +
            '" data-b="' + b + '"><div class="wd-n">' + (a0.line + 1) + '</div><div class="wd-n">' + mslot(1, a1.line) + (a1.line + 1) +
            '</div><div class="wd-c" data-ci="1" data-l="' + a1.line + '">' + lineHtml(res.lines[1][a1.line], state.syn[1][a1.line], null, null, layersFor(1, a1.line)) +
            '</div>' + (isStart ? blockActionsHtml(b) : '') + '</div>');
          first = false;
        }
        while (j < rows.length && rows[j].region === b) {
          var rc = rows[j].cells;
          if (rc[0].kind === 'equal' && rc[1].kind === 'equal') { flush(); context(rows[j]); j++; continue; }
          if (rc[0].line !== null) olds.push(rc[0]);
          if (rc[1].line !== null) news.push(rc[1]);
          j++;
        }
        flush();
        function line(cell, ci) {
          var kc = cellClass(cell.kind, ci), sign = ci === 0 ? '\u2212' : '+';
          var isStart = first;
          if (isStart) { var rb = riskBannerHtml(b); if (rb) out.push(rb); }
          var extra = isHiddenBlock(b) ? ' wd-cosm-hide' : ((res.blocks[b].move ? ' wd-moved' : '') + (isKept(b) ? ' wd-kept' : ''));
          var cls = 'wd-row u wd-inblk' + (isStart ? ' wd-bstart' : '') + extra;
          first = false;
          out.push('<div class="' + cls + '" data-b="' + b + '"><div class="wd-n">' + (ci === 0 ? cell.line + 1 : '') + '</div><div class="wd-n">' +
            (ci === 1 ? mslot(1, cell.line) + (cell.line + 1) : '') + '</div><div class="wd-c ' + kc + '" data-ci="' + ci + '" data-l="' + cell.line + '"><span class="wd-sign" aria-hidden="true">' + sign + '</span>' +
            '<span class="wd-sr">' + SR[kc] + '</span>' + lineHtml(res.lines[ci][cell.line], state.syn[ci][cell.line], cell.marks, ci === 0 ? 'm-del' : 'm-ins', layersFor(ci, cell.line)) +
            '</div>' + (isStart ? blockActionsHtml(b) : '') + '</div>');
        }
        i = j;
      }
      return out.join('');
    }

    function trackRows() {
      var res = state.res, out = [];
      res.rows.forEach(function (row, idx) {
        var c0 = row.cells[0], c1 = row.cells[1];
        var attrs = rowAttrs(row, idx).replace('class="wd-row', 'class="wd-row t');
        if (row.region < 0) {
          out.push('<div' + attrs + '><div class="wd-n">' + mslot(1, c1.line) + (c1.line + 1) + '</div><div class="wd-c" data-ci="1" data-l="' + c1.line + '">' +
            (res.lines[1][c1.line] ? esc(res.lines[1][c1.line]) : '<span class="wd-empty">\u200b</span>') + '</div></div>');
          return;
        }
        var body;
        if (c0.line !== null && c1.line !== null && c1.segs) {
          body = c1.segs.map(function (s) {
            if (s.t === 'eq') return esc(s.text);
            if (s.t === 'del') return '<del><span class="wd-sr">removed: </span>' + esc(s.text) + '</del>';
            return '<ins><span class="wd-sr">added: </span>' + esc(s.text) + '</ins>';
          }).join(c1.whole ? '<br>' : '');
        } else if (c1.line !== null) {
          body = '<ins><span class="wd-sr">added: </span>' + esc(res.lines[1][c1.line]) + '</ins>';
        } else {
          body = '<del><span class="wd-sr">removed: </span>' + esc(res.lines[0][c0.line]) + '</del>';
        }
        var num = c1.line !== null ? mslot(1, c1.line) + (c1.line + 1) : '';
        var isStart = row.region >= 0 && res.blocks[row.region].row === idx;
        if (isStart) { var rb = riskBannerHtml(row.region); if (rb) out.push(rb); }
        out.push('<div' + attrs + '><div class="wd-n">' + num + '</div><div class="wd-c' + (c1.line === null ? ' k-del' : '') + '" data-ci="' + (c1.line !== null ? 1 : 0) +
          '" data-l="' + (c1.line !== null ? c1.line : c0.line) + '">' + (body || '<span class="wd-empty">\u200b</span>') + '</div>' +
          (isStart ? blockActionsHtml(row.region) : '') + '</div>');
      });
      return out.join('');
    }

    /* ---------------- status ---------------- */

    function statusHtml() {
      if (isImageDiff()) {
        var p0 = payload.panes[0], p1 = payload.panes[1];
        var s0 = p0.image ? (fmtBytes(p0.bytes) || 'present') : 'absent';
        var s1 = p1.image ? (fmtBytes(p1.bytes) || 'present') : 'absent';
        return '<b>Image diff</b> \u00b7 ' + esc(p0.label || 'Base') + ': ' + s0 + ' \u2192 ' + esc(p1.label || 'Compare') + ': ' + s1;
      }
      var res = state.res, s, h;
      if (!res.blocks.length) {
        var same = '<span class="wd-same">No differences between these versions</span>';
        if (state.proseWords && state.proseWords[1] !== null) {
          same += ' \u00b7 Prose: ' + fmtInt(state.proseWords[1]) + ' words';
        }
        return same;
      }
      if (state.mode === 'two') {
        s = res.stats[0];
        var nk = keptCount(), nc = cosmeticCount(), nm = moveCount(), visN = visibleBlocks().length;
        var chLabel = state.hideCosmetic && nc
          ? '<b>' + visN + '</b> change' + (visN === 1 ? '' : 's') + ' (' + nc + ' cosmetic hidden)'
          : '<b>' + res.blocks.length + '</b> change' + (res.blocks.length === 1 ? '' : 's');
        var wSummary;
        if (state.proseWords && state.proseWords[0] !== null && state.proseWords[1] !== null) {
          var pd = state.proseWords[1] - state.proseWords[0];
          wSummary = 'Prose: ' + fmtInt(state.proseWords[0]) + ' \u2192 ' + fmtInt(state.proseWords[1]) + ' (' + fmtDelta(pd) + ')';
        } else {
          var wd = res.words[1] - res.words[0];
          wSummary = fmtInt(res.words[0]) + ' \u2192 ' + fmtInt(res.words[1]) + ' words (' + fmtDelta(wd) + ')';
        }
        h = chLabel +
          (nm ? ' \u00b7 <span class="wd-move-stat">' + nm + ' moved</span>' : '') +
          (nk ? ' \u00b7 <span class="wd-kept-stat">' + nk + ' of ' + res.blocks.length + ' kept</span>' : '') +
          ' \u00b7 <span class="wd-plus">' + fmtInt(s.added) + ' words added</span>' +
          ' \u00b7 <span class="wd-minus">' + fmtInt(s.removed) + ' removed</span>' +
          ' \u00b7 ' + wSummary;
      } else {
        var conf = res.blocks.filter(function (b) { return b.conflict; }).length;
        h = 'Mine: <b>' + res.stats[0].blocks + '</b> changes (' + '<span class="wd-plus">+' + fmtInt(res.stats[0].added) + '</span> ' +
          '<span class="wd-minus">\u2212' + fmtInt(res.stats[0].removed) + '</span> words) \u00b7 Theirs: <b>' + res.stats[1].blocks + '</b> changes (' +
          '<span class="wd-plus">+' + fmtInt(res.stats[1].added) + '</span> <span class="wd-minus">\u2212' + fmtInt(res.stats[1].removed) + '</span> words)' +
          ' \u00b7 <span class="' + (conf ? 'wd-conf' : '') + '"><b>' + conf + '</b> conflict' + (conf === 1 ? '' : 's') + '</span>';
      }
      return h + meaningStatus() + riskStatus() + ' <span class="wd-keys">\u00b7 n and p step through changes \u00b7 ? for keys</span>';
    }

    /* ---------------- ruler ---------------- */

    function rulerHtml() {
      var res = state.res, total = Math.max(1, state.rowEls ? state.rowEls.length : res.rows.length), h = '';
      res.blocks.forEach(function (b, i) {
        if (isHiddenBlock(i)) return;
        var top = (b.row / res.rows.length) * 100, height = ((b.lastRow - b.row + 1) / res.rows.length) * 100;
        var cls = 'wd-rmark' + (b.conflict ? ' is-conf' : '') + (b.move ? ' is-moved' : '') + (isKept(i) ? ' is-kept' : '');
        h += '<button type="button" class="' + cls + '" data-bi="' + i + '" style="top:' + top.toFixed(3) + '%;height:max(3px,' + height.toFixed(3) + '%)" tabindex="-1" aria-label="Change ' + (i + 1) + '"></button>';
      });
      if (state.meanOn && state.mean) {
        state.mean.toCheck.forEach(function (it, i) {
          if (it.row === undefined) return;
          h += '<button type="button" class="wd-rmark is-mean v-' + it.verdict + '" data-mi="' + it.id + '" style="top:' + (it.row / res.rows.length * 100).toFixed(3) +
            '%" tabindex="-1" aria-label="Meaning check ' + (i + 1) + '"></button>';
        });
      }
      if (state.risk && state.risk.items.length) {
        state.risk.items.forEach(function (it) {
          h += '<button type="button" class="wd-rmark is-risk is-' + it.severity + '" data-bi="' + it.block + '" style="top:' + (it.row / res.rows.length * 100).toFixed(3) +
            '%" tabindex="-1" aria-label="' + esc(it.title) + '"></button>';
        });
      }
      return h;
    }

    /* ---------------- meaning checks ---------------- */

    function modelWanted() {
      var m = payload.meaning;
      return !!(Meaning && m && m.status === 'ready' && m.base && prefs.meaningModel !== false);
    }
    function controller() {
      if (!modelWanted()) return null;
      var m = payload.meaning;
      return Meaning.model(m.base, { model: m.model, dtypes: m.dtypes });
    }

    function subscribeModel() {
      var ctl = controller();
      if (state.ctl === ctl) return;
      if (state.unsub) { state.unsub(); state.unsub = null; }
      state.ctl = ctl;
      if (ctl) { state.ctlState = ctl.state; state.unsub = ctl.subscribe(onModel); }
    }

    function requestModel() {
      var ctl = state.ctl;
      if (ctl && state.meanOn && state.mean && state.mean.items.length) ctl.request(state.mean.items);
    }

    function analyseMeaning() {
      state.mean = null;
      if (!Meaning) return;
      try { state.mean = Meaning.analyse(state.res, state.lang); } catch (e) { state.mean = null; return; }
      subscribeModel();
      var ctl = state.ctl;
      state.mean.items.forEach(function (it) { Meaning.applyModel(it, ctl && ctl.state === 'ready' ? ctl.cache.get(it.key) : null); });
      indexMeaning();
      requestModel();
    }

    function indexMeaning() {
      var M = state.mean, nf = state.res.lines.length, c;
      M.slots = {}; M.rowOf = [];
      for (c = 0; c < nf; c++) M.rowOf.push({});
      state.res.rows.forEach(function (row, ri) {
        row.cells.forEach(function (cell, ci) {
          if (cell && cell.line !== null && M.rowOf[ci][cell.line] === undefined) M.rowOf[ci][cell.line] = ri;
        });
      });
      M.items.forEach(function (it) {
        var k = it.anchor.ci + ':' + it.anchor.line;
        (M.slots[k] = M.slots[k] || []).push(it.id);
        it.row = M.rowOf[it.anchor.ci][it.anchor.line];
      });
      relayer();
    }

    function mergeSpans(list) {
      list.sort(function (a, b) { return a[0] - b[0]; });
      var out = [];
      list.forEach(function (s) {
        var last = out[out.length - 1];
        if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
        else out.push([s[0], s[1], s[2]]);
      });
      return out;
    }

    // Per file and line: [trigger words, sentences of side 1, sentences of side 2].
    function relayer() {
      var M = state.mean, nf = state.res.lines.length;
      M.lay = [];
      for (var c = 0; c < nf; c++) M.lay.push({});
      function add(ci, line, layer, s, e, cls) {
        var L = M.lay[ci][line] || (M.lay[ci][line] = [[], [], []]);
        L[layer].push([s, e, cls]);
      }
      M.items.forEach(function (it) {
        if (!Meaning.TO_CHECK[it.verdict]) return;
        it.rules.flags.forEach(function (f) {
          f.aLines.forEach(function (p) { add(0, p.line, 0, p.s, p.e, 'mt'); });
          f.bLines.forEach(function (p) { add(it.side, p.line, 0, p.s, p.e, 'mt'); });
        });
        it.a.lines.forEach(function (p) { add(0, p.line, it.side, p.s, p.e, 'mz z' + it.id); });
        it.b.lines.forEach(function (p) { add(it.side, p.line, it.side, p.s, p.e, 'mz z' + it.id); });
      });
      M.lay.forEach(function (o) {
        Object.keys(o).forEach(function (l) {
          o[l] = o[l].map(function (L, i) { return i === 0 ? mergeSpans(L) : L.sort(function (a, b) { return a[0] - b[0]; }); });
        });
      });
      M.toCheck = M.items.filter(function (it) { return Meaning.TO_CHECK[it.verdict]; })
        .sort(function (a, b) { return (a.row - b.row) || (a.side - b.side) || (a.id - b.id); });
    }

    function layersFor(ci, line) {
      var M = state.mean;
      return state.meanOn && M && M.lay && M.lay[ci] ? M.lay[ci][line] || null : null;
    }

    function modelBusy() {
      var ctl = state.ctl;
      return !!ctl && state.meanOn && (ctl.state === 'idle' || ctl.state === 'loading' || (ctl.state === 'ready' && ctl.waiting() > 0));
    }

    function slotVerdict(ids) {
      var M = state.mean, best = null, pend = false;
      ids.forEach(function (id) {
        var it = M.items[id];
        if (it.verdict && (!best || Meaning.SEV[it.verdict] > Meaning.SEV[best])) best = it.verdict;
        if (!it.model) pend = true;
      });
      if (best && (Meaning.TO_CHECK[best] || !pend || !modelBusy())) return best;
      return pend && modelBusy() ? 'pending' : best;
    }

    function mslot(ci, line) {
      var M = state.mean;
      if (!state.meanOn || !M || !M.slots || line === null) return '';
      var ids = M.slots[ci + ':' + line];
      if (!ids) return '';
      var v = slotVerdict(ids);
      if (!v) return '';
      var label = v === 'pending' ? 'Meaning check: the model is reading this sentence'
        : 'Meaning check: ' + Meaning.LABEL[v] + (ids.length > 1 ? ' (' + ids.length + ' sentences on this line)' : '');
      return '<span class="wd-mslot" data-mk="' + ci + ':' + line + '"><button type="button" class="wd-mb v-' + v + '" title="' + esc(label) +
        '" aria-label="' + esc(label) + '" aria-expanded="false">' + (v === 'pending' ? '' : Meaning.ICON[v]) + '</button></span>';
    }

    function meaningBtn() {
      var M = state.mean;
      if (!M || !M.prose) return '';
      var n = state.meanOn ? M.toCheck.length : 0;
      return btn('meaning', 'Meaning' + (n ? '<span class="wd-mcount">' + n + '</span>' : ''), null,
        'Meaning checks: changed sentences whose meaning may have moved (m and M step through them)');
    }

    function riskBtn() {
      var R = state.risk;
      if (!R || !R.items.length) return '';
      return btn('risks', 'Risks<span class="wd-rcount' + (R.highCount ? ' is-high' : '') + '">' + R.items.length + '</span>', null,
        'Risk flags: citations, cross-references and code-chunk edits (r and R step through them)');
    }

    function outlineBtn() {
      if (!state.outline || !state.outline.hasOutline) return '';
      return btn('outline', 'Outline', state.outlineOn, 'Show or hide section outline strip (o)');
    }

    function outlineHtml() {
      if (!state.outline || !state.outline.hasOutline || !state.outlineOn || isImageDiff()) return '';
      var pills = state.outline.sections.map(function (sec, idx) {
        var n = state.hideCosmetic ? sec.changes : sec.totalChanges;
        var cls = 'wd-sec' + (n > 0 ? ' has-chg' : '') + (sec.highRisks > 0 ? ' has-high' : '') + (sec.level >= 3 ? ' is-sub' : '');
        var tip = sec.title + ' (line ' + sec.line + ')' + (n ? ': ' + n + (n === 1 ? ' change' : ' changes') : ': unchanged') +
          (sec.highRisks ? ', ' + sec.highRisks + ' high risk' : '');
        return '<button type="button" class="' + cls + '" data-act="goto-sec" data-si="' + idx + '" title="' + esc(tip) + '">' +
          '<span class="wd-sec-t">' + esc(sec.title) + '</span>' +
          (n > 0 ? '<span class="wd-sec-n' + (sec.highRisks > 0 ? ' is-high' : '') + '">' + n + '</span>' : '') +
          '</button>';
      }).join('');
      return '<div class="wd-outline" role="navigation" aria-label="Document sections"><span class="wd-hist-label">Sections</span><div class="wd-sec-list">' + pills + '</div></div>';
    }

    function renderImageCompareHtml(p0, p1, viewMode, splitPct) {
      var both = !!(p0.image && p1.image);
      if (both && viewMode === 'swipe') {
        var pct = splitPct;
        return '<div class="wd-img-wrap wd-img-swipe-wrap">' +
          '<div class="wd-img-stage">' +
            '<img class="wd-img-base" src="' + esc(p0.image) + '" alt="' + esc(p0.label || 'Before') + '">' +
            '<div class="wd-img-over" style="clip-path:inset(0 0 0 ' + pct + '%)">' +
              '<img class="wd-img-cmp" src="' + esc(p1.image) + '" alt="' + esc(p1.label || 'After') + '">' +
            '</div>' +
            '<div class="wd-img-div" style="left:' + pct + '%"></div>' +
            '<span class="wd-img-tag wd-img-tag-l">' + esc(p0.label || 'Base') + '</span>' +
            '<span class="wd-img-tag wd-img-tag-r">' + esc(p1.label || 'Compare') + '</span>' +
          '</div>' +
          '<label class="wd-img-slider-row"><span>' + esc(p0.label || 'Base') + '</span>' +
            '<input type="range" class="wd-img-range" min="0" max="100" value="' + pct + '" aria-label="Swipe between old and new image">' +
          '<span>' + esc(p1.label || 'Compare') + '</span></label>' +
        '</div>';
      }
      function card(p, role) {
        return '<div class="wd-img-card"><div class="wd-img-head"><span class="wd-hlabel">' + esc(p.label || role) + '</span>' +
          (p.sublabel ? '<span class="wd-hsub">' + esc(p.sublabel) + '</span>' : '') +
          (p.bytes ? '<span class="wd-img-meta">' + fmtBytes(p.bytes) + '</span>' : '') + '</div>' +
          '<div class="wd-img-box">' + (p.image ? '<img src="' + esc(p.image) + '" alt="' + esc(p.label || role) + '">' : '<span class="wd-absent">Image not present</span>') + '</div></div>';
      }
      return '<div class="wd-img-wrap wd-img-side">' + card(p0, 'Before') + card(p1, 'After') + '</div>';
    }

    function imageDiffHtml() {
      return renderImageCompareHtml(payload.panes[0], payload.panes[1], state.imgView, state.imgSplit);
    }

    function showMathModal(ri) {
      var panel = root.querySelector('.wd-rpanel'); if (!panel) return;
      var card = panel.querySelector('.wd-rcard'), R = state.risk;
      var it = R && R.items[ri];
      if (!it || !it.math || !Quarto || !Quarto.renderMathHtml) { showRiskPanel(); return; }
      state.figModalRi = null;
      card.classList.remove('wd-rcard-wide');
      var oldHtml = it.math.old ? Quarto.renderMathHtml(it.math.old) : '<span class="wd-mmuted">(none)</span>';
      var newHtml = it.math.new ? Quarto.renderMathHtml(it.math.new) : '<span class="wd-mmuted">(removed)</span>';
      card.innerHTML = '<div class="wd-help-title" role="heading" aria-level="3">' + esc(it.title) + '</div>' +
        '<p class="wd-mnote">Line ' + it.line + ' \u00b7 Rendered preview of the changed equation.</p>' +
        '<div class="wd-math-cmp">' +
          '<div class="wd-math-box is-old"><div class="wd-math-lbl">Before</div><div class="wd-math-eq">' + oldHtml + '</div>' +
            (it.math.old ? '<code class="wd-math-raw">' + esc(it.math.old) + '</code>' : '') + '</div>' +
          '<div class="wd-math-box is-new"><div class="wd-math-lbl">After</div><div class="wd-math-eq">' + newHtml + '</div>' +
            (it.math.new ? '<code class="wd-math-raw">' + esc(it.math.new) + '</code>' : '') + '</div>' +
        '</div>' +
        '<div class="wd-math-foot">' +
          '<button type="button" class="wd-btn" data-act="risks">All risk flags</button>' +
          '<button type="button" class="wd-btn" data-act="rpanel-close">Close</button>' +
        '</div>';
      state.riskPanelOpen = true;
      panel.hidden = false;
    }

    function showFigureModal(ri) {
      var panel = root.querySelector('.wd-rpanel'); if (!panel) return;
      var card = panel.querySelector('.wd-rcard'), R = state.risk;
      var it = R && R.items[ri];
      if (!it || !it.figure) { showRiskPanel(); return; }
      var fig = it.figure;
      var basePane = state.mode === 'three' ? payload.panes[1] : payload.panes[0];
      var cmpPane = state.mode === 'three' ? payload.panes[0] : payload.panes[1];
      var p0 = {
        label: (basePane && basePane.label) || 'Before',
        sublabel: fig.oldPath || '',
        image: fig.oldSrc || null,
        bytes: fig.oldBytes || null
      };
      var p1 = {
        label: (cmpPane && cmpPane.label) || 'After',
        sublabel: fig.newPath || '',
        image: fig.newSrc || null,
        bytes: fig.newBytes || null
      };
      var both = !!(p0.image && p1.image);
      var viewMode = both && state.figModalView === 'swipe' ? 'swipe' : 'side';
      var pathDesc = (fig.oldPath && fig.newPath && fig.oldPath !== fig.newPath)
        ? (fig.oldPath + ' \u2192 ' + fig.newPath)
        : (fig.newPath || fig.oldPath || '');
      var modeSeg = both
        ? '<div class="wd-seg wd-rfilter" role="group" aria-label="Figure comparison layout">' +
            btn('fig-modal-side', 'Side by side', viewMode !== 'swipe', 'Show both images side by side') +
            btn('fig-modal-swipe', 'Swipe', viewMode === 'swipe', 'Drag slider to compare images') +
          '</div>'
        : '';
      state.figModalRi = ri;
      state.riskPanelOpen = true;
      card.classList.add('wd-rcard-wide');
      card.innerHTML = '<div class="wd-rhead">' +
          '<div class="wd-help-title" role="heading" aria-level="3">' + esc(it.title) + '</div>' +
          modeSeg +
        '</div>' +
        '<p class="wd-mnote">Line ' + it.line + (pathDesc ? ' \u00b7 ' + esc(pathDesc) : '') + '</p>' +
        '<div class="wd-fig-modal-body">' + renderImageCompareHtml(p0, p1, viewMode, state.figModalSplit) + '</div>' +
        '<div class="wd-math-foot">' +
          '<button type="button" class="wd-btn" data-act="risks">All risk flags</button>' +
          '<button type="button" class="wd-btn" data-act="rpanel-close">Close</button>' +
        '</div>';
      panel.hidden = false;
    }

    function cosmeticBtn() {
      var n = cosmeticCount();
      if (!n) return '';
      var lbl = state.hideCosmetic ? n + ' cosmetic hidden' : 'Hide cosmetic (' + n + ')';
      return btn('cosmetic', lbl, state.hideCosmetic, 'Hide whitespace, re-wrapped lines and typographic tweaks (f)');
    }

    function riskStatus() {
      var R = state.risk;
      if (!R || !R.items.length) return '';
      var n = R.items.length;
      return ' \u00b7 <span class="wd-risk-stat' + (R.highCount ? ' is-high' : '') + '">' + n + ' risk flag' + (n === 1 ? '' : 's') + '</span>';
    }

    function filteredRisks() {
      var R = state.risk;
      if (!R || !R.items || !R.items.length) return [];
      if (state.riskFilter === 'high') {
        return R.items.filter(function (it) { return it.severity === 'high'; });
      }
      return R.items;
    }

    function showRiskPanel() {
      var panel = root.querySelector('.wd-rpanel'); if (!panel) return;
      var card = panel.querySelector('.wd-rcard'), R = state.risk;
      if (!R || !R.items.length) { panel.hidden = true; return; }
      state.figModalRi = null;
      card.classList.remove('wd-rcard-wide');
      var kindLabel = {
        citation: 'Citation', xref: 'Cross-reference', chunk: 'Code chunk',
        inline: 'Inline code', yaml: 'YAML header', math: 'Equation',
        table: 'Table', figure: 'Figure', footnote: 'Footnote',
        callout: 'Callout', shortcode: 'Shortcode'
      };
      var isHighOnly = state.riskFilter === 'high';
      var shown = filteredRisks();
      var filterHtml = '<div class="wd-seg wd-rfilter" role="group" aria-label="Filter risk flags">' +
        btn('rfilter-all', 'All (' + R.items.length + ')', !isHighOnly, 'Show all risk flags') +
        btn('rfilter-high', 'High (' + R.highCount + ')', isHighOnly, 'Show high-severity risk flags only') +
        '</div>';
      var list = shown.length
        ? '<ol class="wd-mlist">' + shown.map(function (it) {
            var icon = it.severity === 'high' ? '!' : '\u26a0';
            var figBtn = it.figure
              ? '<button type="button" class="wd-btn wd-rinline-btn" data-act="figure-preview" data-ri="' + it.id +
                  '" title="Compare before and after image">Compare image</button>'
              : '';
            return '<li><div class="wd-rrow"><button type="button" class="wd-rgo-btn" data-act="rgo" data-ri="' + it.id + '">' +
              '<span class="wd-rpill is-' + it.severity + '" aria-hidden="true">' + icon + '</span>' +
              '<span class="wd-mgo-body"><span class="wd-mgo-v">' + esc(it.title) + '</span>' +
              '<span class="wd-mgo-s">' + esc((kindLabel[it.kind] || it.kind) + ' \u00b7 ' + it.detail) + '</span></span>' +
              '<span class="wd-mgo-l">line ' + it.line + '</span></button>' + figBtn + '</div></li>';
          }).join('') + '</ol>'
        : '<p class="wd-mnote wd-rempty">No high-severity risk flags in this diff.</p>';
      var bibNote = R.bibFiles.length
        ? '<p class="wd-mnote">Citations checked against: ' + esc(R.bibFiles.join(', ')) + '.</p>'
        : '<p class="wd-mnote">No .bib file found for this document; citation keys were not checked against a bibliography.</p>';
      var intro = isHighOnly
        ? 'Showing high-severity risk flags only. Press <b>r</b> / <b>R</b> to step through them.'
        : 'Citations, cross-references, code chunks, equations, tables and figures touched by these edits. Press <b>r</b> / <b>R</b> to step through them.';
      card.innerHTML = '<div class="wd-rhead"><div class="wd-help-title" role="heading" aria-level="3">Risk flags</div>' +
        filterHtml + '</div>' +
        '<p class="wd-mnote">' + intro + '</p>' +
        list + bibNote +
        '<button type="button" class="wd-btn" data-act="rpanel-close">Close</button>';
      panel.hidden = false;
    }

    function gotoRisk(dir) {
      var R = state.risk;
      if (!R || !R.items.length) { toast('No risk flags here'); return; }
      var list = filteredRisks();
      if (!list.length) { toast('No high-severity risk flags here'); return; }
      var pos = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === state.rcur) { pos = i; break; }
      }
      var nextIdx = pos < 0 ? (dir > 0 ? 0 : list.length - 1) : ((pos + dir) % list.length + list.length) % list.length;
      var it = list[nextIdx];
      state.rcur = it.id;
      goto(it.block);
      toast((nextIdx + 1) + ' of ' + list.length + (state.riskFilter === 'high' ? ' high' : '') + ': ' + it.title);
    }

    function meaningStatus() {
      var M = state.mean;
      if (!state.meanOn || !M || !M.items.length) return '';
      var n = M.toCheck.length, ctl = state.ctl, extra = '';
      if (ctl && ctl.state === 'loading') extra = ', loading the model';
      else if (ctl && ctl.state === 'ready' && ctl.waiting()) extra = ', the model is reading';
      return ' \u00b7 <button type="button" class="wd-mlink" data-act="meaning">' + (n ? n + ' meaning ' + (n === 1 ? 'check' : 'checks') : 'no meaning flags') +
        '</button><span class="wd-mstate">' + extra + '</span>';
    }

    function trunc(s, n) { n = n || 240; return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }

    function popHtml(ids, focus) {
      var M = state.mean, n = M.toCheck.length, h = '';
      var order = ids.slice().sort(function (a, b) { return a === focus ? -1 : b === focus ? 1 : a - b; });
      order.forEach(function (id) {
        var it = M.items[id], v = it.verdict || (modelBusy() ? 'pending' : null), idx = M.toCheck.indexOf(it);
        h += '<section class="wd-mitem' + (id === focus ? ' is-focus' : '') + '" data-mi="' + id + '"><header>' +
          '<span class="wd-mchip v-' + (v || 'none') + '">' + (v && v !== 'pending' ? '<span class="wd-mico" aria-hidden="true">' + Meaning.ICON[v] + '</span>' + esc(Meaning.LABEL[v]) : v ? 'Reading\u2026' : 'No flags') + '</span>' +
          (idx >= 0 ? '<span class="wd-mnum">' + (idx + 1) + ' of ' + n + '</span>' : '') + '</header><ul>';
        it.rules.flags.forEach(function (f) { h += '<li><span class="wd-msrc">Rule</span>' + esc(f.text) + '</li>'; });
        if (it.model) h += '<li><span class="wd-msrc">Model</span>' + esc(Meaning.modelText(it.model)) + '</li>';
        else if (modelBusy()) h += '<li class="wd-mmuted"><span class="wd-msrc">Model</span>reading\u2026</li>';
        if (!it.rules.flags.length && !it.model && !modelBusy()) h += '<li class="wd-mmuted">No rule matched this change.</li>';
        h += '</ul><div class="wd-mpair"><div class="wd-mold"><span class="wd-sr">Before: </span>' + esc(trunc(it.a.clean)) +
          '</div><div class="wd-mnew"><span class="wd-sr">After: </span>' + esc(trunc(it.b.clean)) + '</div></div></section>';
      });
      return h + '<footer>A hint to check, not a verdict \u00b7 <kbd>m</kbd> next \u00b7 <kbd>M</kbd> previous \u00b7 ' +
        '<button type="button" class="wd-linkbtn" data-act="meaning">All checks</button></footer>';
    }

    function selectSentence(id) {
      root.querySelectorAll('.mz.on').forEach(function (e) { e.classList.remove('on'); });
      if (id !== null && id !== undefined) root.querySelectorAll('.z' + id).forEach(function (e) { e.classList.add('on'); });
    }

    function meaningItemFromEl(el) {
      var M = state.mean;
      if (!M || !el || !el.className) return null;
      var re = /\bz(\d+)\b/g, m, best = null, bestSev = -1;
      while ((m = re.exec(el.className))) {
        var id = +m[1], it = M.items[id];
        if (!it || !Meaning.TO_CHECK[it.verdict]) continue;
        var key = it.anchor.ci + ':' + it.anchor.line;
        if (!M.slots[key]) continue;
        var sev = Meaning.SEV[it.verdict] || 0;
        if (!best || sev > bestSev) { best = it; bestSev = sev; }
      }
      return best;
    }

    function openPop(key, focus) {
      var M = state.mean;
      if (!M || !M.slots[key]) return;
      closePop();
      var slot = root.querySelector('.wd-mslot[data-mk="' + key + '"]');
      if (!slot) return;
      var ids = M.slots[key];
      if (focus === undefined || ids.indexOf(focus) < 0) {
        focus = ids.slice().sort(function (a, b) {
          return (Meaning.SEV[M.items[b].verdict] || -1) - (Meaning.SEV[M.items[a].verdict] || -1) || a - b;
        })[0];
      }
      state.mpop = { key: key, focus: focus };
      var idx = M.toCheck.indexOf(M.items[focus]);
      if (idx >= 0) state.mcur = idx;
      var pop = document.createElement('div');
      pop.className = 'wd-mpop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Meaning check');
      pop.innerHTML = popHtml(ids, focus);
      state.scroll.appendChild(pop);
      var sc = state.scroll, sr = sc.getBoundingClientRect(), br = slot.getBoundingClientRect();
      var top = br.bottom - sr.top + sc.scrollTop + 4;
      var left = br.left - sr.left + sc.scrollLeft;
      var maxLeft = sc.scrollLeft + sc.clientWidth - pop.offsetWidth - 8;
      pop.style.top = top + 'px';
      pop.style.left = Math.max(sc.scrollLeft + 4, Math.min(left, maxLeft)) + 'px';
      selectSentence(focus);
      var b = slot.querySelector('.wd-mb');
      if (b) b.setAttribute('aria-expanded', 'true');
    }

    function closePop() {
      var pop = root.querySelector('.wd-mpop');
      if (pop) pop.parentNode.removeChild(pop);
      root.querySelectorAll('.wd-mb[aria-expanded="true"]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
      selectSentence(null);
      state.mpop = null;
    }

    function showItem(it) {
      if (!it) return;
      var key = it.anchor.ci + ':' + it.anchor.line;
      var slot = root.querySelector('.wd-mslot[data-mk="' + key + '"]');
      if (!slot) return;
      markCur(it.block);
      scrollToEl(slot.closest('.wd-row') || slot);
      openPop(key, it.id);
    }

    function gotoMeaning(dir) {
      var M = state.mean;
      if (!M || !M.prose) return;
      if (!state.meanOn) { state.meanOn = true; prefs.meaning = true; savePrefs(prefs); requestModel(); redraw(); }
      var list = M.toCheck;
      if (!list.length) { toast(M.items.length ? 'No meaning checks need a look' : 'No changed sentences to check'); return; }
      var cur = state.mpop ? list.indexOf(M.items[state.mpop.focus]) : -1;
      if (cur < 0) cur = state.mcur;
      var next = cur < 0 ? (dir > 0 ? 0 : list.length - 1) : ((cur + dir) % list.length + list.length) % list.length;
      state.mcur = next;
      showItem(list[next]);
    }

    var STAGE = {
      worker: 'Starting the model worker.',
      library: 'Loading Transformers.js.',
      tokenizer: 'Reading the tokenizer.',
      model: 'Reading the model file.',
      check: 'Running the self-check.'
    };
    function modelSectionHtml() {
      var m = payload.meaning, ctl = state.ctl, size = m && m.size ? m.size : 'about 120 MB';
      if (!m || (!hooks.shiny && m.status !== 'ready')) {
        return '<p class="wd-mmuted">The optional model runs in the viewer that <code>word_diff()</code> opens in RStudio or Positron. Here, only the rules run.</p>';
      }
      if (state.mdl === 'downloading') {
        return '<p><span class="wd-spin" aria-hidden="true"></span> Downloading the model (' + esc(size) + '). R is busy until it finishes, which can take a minute or two.</p>';
      }
      if (m.status !== 'ready') {
        return '<p>Add a small model that reads each changed sentence in both directions and catches rewordings the rules miss. ' +
          'It runs on this computer and your text is never sent anywhere. The one-off download (' + esc(size) + ') comes from Hugging Face and jsDelivr.</p>' +
          (state.mdlError ? '<p class="wd-merr">The download failed: ' + esc(state.mdlError) + '</p>' : '') +
          '<button type="button" class="wd-btn wd-primary" data-act="mdl-download">Download the model</button>';
      }
      if (!ctl) return '<p>The model is downloaded but switched off.</p><button type="button" class="wd-btn" data-act="mdl-on">Use the model</button>';
      switch (ctl.state) {
        case 'idle':
        case 'loading':
          return '<p><span class="wd-spin" aria-hidden="true"></span> Loading the model' + (ctl.progress ? ' (' + Math.round(ctl.progress * 100) + '%)' : '') + '\u2026</p>' +
            (STAGE[ctl.stage] ? '<p class="wd-mmuted">' + STAGE[ctl.stage] + '</p>' : '');
        case 'failed':
          return '<p class="wd-merr">' + esc(ctl.message) + ' The rules still run.</p>';
        case 'error':
          return '<p class="wd-merr">The model could not start: ' + esc(ctl.message) + '. The rules still run.</p>';
        default:
          var w = ctl.waiting(), read = state.mean ? state.mean.items.filter(function (it) { return it.model; }).length : 0;
          var dev = ctl.device === 'webgpu' ? ' (WebGPU)' : '';
          return '<p>Model on: ' + (w ? 'reading ' + w + ' more sentence pair' + (w === 1 ? '' : 's') + '\u2026'
            : 'read ' + read + ' sentence pair' + (read === 1 ? '' : 's') + ' here' + dev + '.') + '</p>' +
            '<button type="button" class="wd-btn" data-act="mdl-off">Turn the model off</button>';
      }
    }

    function panelHtml() {
      var M = state.mean, h = '<div class="wd-help-title" role="heading" aria-level="3">Meaning checks</div>' +
        '<p class="wd-mintro">Changed sentences whose meaning may have moved. These are hints to check, not verdicts.</p>' +
        '<p>' + btn('meaning-toggle', 'Show checks in the diff', state.meanOn, 'Show or hide the badges') + '</p>';
      if (M && state.meanOn) {
        var counts = {}, parts = [];
        M.items.forEach(function (it) { if (it.verdict) counts[it.verdict] = (counts[it.verdict] || 0) + 1; });
        ['flip', 'stronger', 'weaker', 'numbers'].forEach(function (v) {
          if (counts[v]) parts.push(counts[v] + ' ' + { flip: 'may have flipped', stronger: 'stronger', weaker: 'weaker', numbers: 'with changed numbers' }[v]);
        });
        h += '<p class="wd-msum">' + M.items.length + ' changed sentence' + (M.items.length === 1 ? '' : 's') +
          (parts.length ? ': ' + parts.join(', ') + '.' : '; none flagged.') +
          (counts.same ? ' ' + counts.same + ' read as the same.' : '') + '</p>';
        if (M.toCheck.length) {
          h += '<ol class="wd-mlist">';
          M.toCheck.slice(0, 80).forEach(function (it) {
            h += '<li><button type="button" data-act="mgo" data-mi="' + it.id + '"><span class="wd-mchip v-' + it.verdict + '"><span class="wd-mico" aria-hidden="true">' +
              Meaning.ICON[it.verdict] + '</span>' + esc(Meaning.LABEL[it.verdict]) + '</span><span class="wd-mex">' + esc(trunc(it.b.clean, 110)) +
              '</span><span class="wd-mln">' + (state.mode === 'three' ? (it.side === 1 ? 'Mine ' : 'Theirs ') : '') + 'line ' + (it.anchor.line + 1) + '</span></button></li>';
          });
          h += '</ol>';
        }
      }
      h += '<div class="wd-mmodel">' + modelSectionHtml() + '</div>' +
        '<details class="wd-mhow"><summary>How this works</summary><p>Rules look for exact words: negation (not, no, never), ' +
        'opposite words (increase and decrease), comparison signs, hedges and boosters (may, suggests, shows), association and cause ' +
        '(associated with, causes), quantifiers (some, all) and numbers. The optional model, nli-deberta-v3-xsmall, reads each pair of ' +
        'sentences both ways. If each implies the other, the meaning looks the same. If only the new one implies the old one, the claim got ' +
        'stronger, and if only the old one implies the new one, it got weaker. If they contradict, the meaning may have flipped. The model ' +
        'recognises strict logical implication only, so it is often unsure, and it reads English only.</p></details>' +
        '<p><button type="button" class="wd-btn" data-act="mpanel-close">Close</button></p>';
      return h;
    }

    function showPanel() {
      var p = root.querySelector('.wd-mpanel');
      if (!p) return;
      p.querySelector('.wd-mcard').innerHTML = panelHtml();
      p.hidden = false;
    }

    function updatePanel() {
      var p = root.querySelector('.wd-mpanel');
      if (!p || p.hidden) return;
      var sec = p.querySelector('.wd-mmodel');
      if (sec) sec.innerHTML = modelSectionHtml();
    }

    function updateChrome() {
      var st = root.querySelector('.wd-status');
      if (st) st.innerHTML = statusHtml();
      var b = root.querySelector('[data-act="meaning"].wd-btn');
      if (b && state.mean) {
        var n = state.meanOn ? state.mean.toCheck.length : 0;
        b.innerHTML = 'Meaning' + (n ? '<span class="wd-mcount">' + n + '</span>' : '');
      }
      updatePanel();
    }

    function onModel(ctl) {
      if (!state.mean || ctl !== state.ctl) return;
      var changed = ctl.state !== state.ctlState;
      state.ctlState = ctl.state;
      state.mean.items.forEach(function (it) {
        var sc = ctl.state === 'ready' ? ctl.cache.get(it.key) : null;
        if (sc && !it.model) { Meaning.applyModel(it, sc); changed = true; }
        else if (!sc && it.model) { Meaning.applyModel(it, null); changed = true; }
      });
      if (changed) { relayer(); scheduleRedraw(); }
      updateChrome();
    }

    function scheduleRedraw() {
      clearTimeout(state.redrawTimer);
      state.redrawTimer = setTimeout(redraw, 250);
    }

    // Draw again without losing the reader's place.
    function redraw() {
      clearTimeout(state.redrawTimer);
      if (!state.scroll) { draw(true); return; }
      var top = state.scroll.scrollTop, left = state.scroll.scrollLeft, pop = state.mpop, keep = state.cur;
      var ae = root.ownerDocument.activeElement, focusAct = ae && root.contains(ae) ? ae.getAttribute('data-act') : null;
      var focusMb = ae && ae.classList && ae.classList.contains('wd-mb') ? ae.parentNode.getAttribute('data-mk') : null;
      draw(true);
      if (keep >= 0 && keep < state.res.blocks.length) markCur(keep);
      state.scroll.scrollTop = top; state.scroll.scrollLeft = left;
      if (pop) openPop(pop.key, pop.focus);
      var f = focusAct ? root.querySelector('[data-act="' + focusAct + '"]') : focusMb ? root.querySelector('.wd-mslot[data-mk="' + focusMb + '"] .wd-mb') : null;
      if (f) f.focus();
    }

    /* ---------------- draw ---------------- */

    function draw(noFade) {
      var rows = state.view === 'split' ? splitRows() : state.view === 'unified' ? unifiedRows() : trackRows();
      var cls = ['wd-root', themeClass(), 'wd-mode-' + state.mode, 'wd-view-' + state.view, 'wd-lang-' + state.lang];
      if (state.wrap) cls.push('wd-wrap');
      if (state.cb) cls.push('wd-cb');
      if (prose()) cls.push('wd-prose');
      if (state.meanOn && state.mean && state.mean.items.length) cls.push('wd-mon');
      root.className = cls.join(' ');
      var nb = state.res.blocks.length;
      root.setAttribute('aria-label', 'Word diff of ' + (payload.filename || 'text') + ': ' +
        (nb ? nb + (nb === 1 ? ' change' : ' changes') : 'no differences') +
        (state.mode === 'three' ? ', three-way' : ''));
      if (payload.options && payload.options.fontFamily) root.style.setProperty('--wd-mono', payload.options.fontFamily + ', ' + 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace');
      var gridCls = state.view === 'split' ? 'wd-grid-' + state.order.length : state.view === 'unified' ? 'wd-grid-u' : 'wd-grid-t';
      var bodyHtml = isImageDiff()
        ? '<div class="wd-body"><div class="wd-scroll" tabindex="-1">' + imageDiffHtml() + '</div></div>'
        : '<div class="wd-body"><div class="wd-scroll" tabindex="-1">' + headHtml() +
          '<div class="wd-rows ' + gridCls + (noFade ? '' : ' wd-fade') + '">' + rows + '</div></div>' +
          '<div class="wd-ruler" aria-hidden="true">' + rulerHtml() + '</div></div>';
      root.innerHTML = (payload.options && payload.options.toolbar === false ? '' : toolbarHtml()) +
        historyHtml() +
        outlineHtml() +
        bodyHtml +
        '<div class="wd-status">' + statusHtml() + '</div>' +
        '<div class="wd-help" hidden role="dialog" aria-label="Keyboard shortcuts"><div class="wd-help-card">' +
        '<div class="wd-help-title" role="heading" aria-level="3">Keyboard</div><dl>' +
        '<dt>n / p</dt><dd>Next / previous change</dd>' +
        (state.mode === 'two' ? '<dt>a</dt><dd>Keep (mark reviewed) current change</dd>' : '') +
        (canUndoDisk() ? '<dt>x</dt><dd>Undo current change on disk</dd><dt>z</dt><dd>Restore last undone change</dd>' : '') +
        (state.mean && state.mean.prose ? '<dt>m / M</dt><dd>Next / previous meaning check</dd>' : '') +
        (state.risk && state.risk.items.length ? '<dt>r / R</dt><dd>Next / previous risk flag</dd>' : '') +
        (state.mode === 'two' ? '<dt>u</dt><dd>Split, unified, track changes</dd><dt>s</dt><dd>Swap sides</dd>' : '') +
        '<dt>w</dt><dd>Wrap long lines</dd><dt>i</dt><dd>Ignore whitespace</dd>' +
        (cosmeticCount() ? '<dt>f</dt><dd>Hide or show cosmetic changes</dd>' : '') +
        (state.outline && state.outline.hasOutline ? '<dt>o</dt><dd>Show or hide section outline</dd>' : '') +
        '<dt>c</dt><dd>Colour-blind palette</dd><dt>d</dt><dd>Theme</dd>' +
        (payload.history ? '<dt>[ and ]</dt><dd>Move Base back / forward one commit</dd><dt>{ and }</dt><dd>Move Compare back / forward</dd>' : '') +
        (hooks.shiny ? '<dt>Alt+Down / Alt+Up</dt><dd>Next / previous changed file</dd>' : '') +
        '<dt>Double-click</dt><dd>Open the line in the editor (working tree)</dd><dt>Esc</dt><dd>Close this help, or the viewer</dd></dl>' +
        '<button type="button" class="wd-btn" data-act="help-close">Close</button></div></div>' +
        '<div class="wd-help wd-mpanel" hidden role="dialog" aria-label="Meaning checks"><div class="wd-help-card wd-mcard"></div></div>' +
        '<div class="wd-help wd-rpanel" hidden role="dialog" aria-label="Risk flags"><div class="wd-help-card wd-mcard wd-rcard"></div></div>' +
        '<div class="wd-float" hidden><button type="button" class="wd-btn" data-act="copy">Copy</button>' +
        (hooks.shiny ? '<button type="button" class="wd-btn" data-act="restore">Restore</button>' : '') + '</div>' +
        '<div class="wd-htip" role="tooltip" hidden></div>' +
        '<div class="wd-toast" role="status" aria-live="polite"></div>';
      state.scroll = root.querySelector('.wd-scroll');
      state.rowEls = root.querySelectorAll('.wd-bstart');
      state.mpop = null;
      state.htipIdx = -1;
      sizeColumns();
      updatePos();
      if (state.helpOpen) root.querySelector('.wd-help').hidden = false;
      if (state.panelOpen) showPanel();
      if (state.riskPanelOpen) {
        if (state.figModalRi !== null && state.risk && state.risk.items[state.figModalRi] && state.risk.items[state.figModalRi].figure) {
          showFigureModal(state.figModalRi);
        } else {
          showRiskPanel();
        }
      }
    }

    /* Without wrapping, every row must share fixed column widths. */
    function sizeColumns() {
      var rowsEl = root.querySelector('.wd-rows');
      if (!rowsEl || state.wrap || state.view === 'track') return;
      var probe = document.createElement('span');
      probe.className = 'wd-probe'; probe.textContent = 'MMMMMMMMMMMMMMMMMMMM';
      rowsEl.appendChild(probe);
      var cw = probe.getBoundingClientRect().width / 20 || 7.5;
      rowsEl.removeChild(probe);
      var n0 = rowsEl.querySelector('.wd-n');
      var numW = n0 ? n0.getBoundingClientRect().width : 40;
      var avail = state.scroll.clientWidth;
      var panes = state.view === 'split' ? state.order : [1];
      var nums = state.view === 'unified' ? 2 : panes.length;
      var per = Math.max(120, (avail - numW * nums) / panes.length);
      panes.forEach(function (ci, d) {
        var longest = 0, lines = state.res.lines[ci];
        if (state.view === 'unified') lines = state.res.lines[0].concat(state.res.lines[1]);
        for (var i = 0; i < lines.length; i++) {
          var len = lines[i].length + (lines[i].match(/\t/g) || []).length * 3;
          if (len > longest) longest = len;
        }
        root.style.setProperty('--wd-col' + d, Math.ceil(Math.max(per, longest * cw + 40)) + 'px');
      });
    }

    function updatePos() {
      var el2 = root.querySelector('.wd-pos');
      var vis = visibleBlocks(), n = vis.length;
      if (!el2) return;
      if (!n) { el2.textContent = ''; return; }
      var posIdx = vis.indexOf(state.cur);
      el2.textContent = posIdx >= 0 ? (posIdx + 1) + ' / ' + n : n + (n === 1 ? ' change' : ' changes');
    }

    function stepVisible(dir) {
      var vis = visibleBlocks(), n = vis.length;
      if (!n) return;
      var posIdx = vis.indexOf(state.cur);
      var nxt = posIdx < 0 ? (dir > 0 ? 0 : n - 1) : ((posIdx + dir) % n + n) % n;
      goto(vis[nxt]);
    }

    function markCur(bi) {
      state.cur = bi;
      root.querySelectorAll('.wd-cur').forEach(function (e) { e.classList.remove('wd-cur'); });
      var rows = root.querySelectorAll('.wd-row[data-b="' + state.cur + '"]');
      rows.forEach(function (e) { e.classList.add('wd-cur'); });
      updatePos();
      return rows;
    }

    function scrollToEl(el) {
      var reduce = root.ownerDocument.defaultView.matchMedia && root.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var sc = state.scroll, r0 = el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
      var target = sc.scrollTop + (r0.top - sr.top) - sr.height / 3;
      if (sc.scrollTo) sc.scrollTo({ top: Math.max(0, target), behavior: reduce ? 'auto' : 'smooth' }); else sc.scrollTop = target;
    }

    function goto(bi) {
      var n = state.res.blocks.length; if (!n) return;
      var rows = markCur(((bi % n) + n) % n);
      if (rows.length) scrollToEl(rows[0]);
    }

    function toast(msg) {
      var t = root.querySelector('.wd-toast'); if (!t) return;
      t.textContent = msg; t.classList.add('on');
      clearTimeout(state.toastTimer);
      state.toastTimer = setTimeout(function () { t.classList.remove('on'); }, 1800);
    }

    function keepBlock(bi) {
      if (state.mode !== 'two' || !state.res.blocks.length) return;
      if (bi === undefined || bi === null || isNaN(bi) || bi < 0) bi = state.cur >= 0 ? state.cur : 0;
      if (bi >= state.res.blocks.length) return;
      var m = keptMap(), k = state.blockKeys[bi];
      var nowKept = !m[k];
      if (nowKept) m[k] = true; else delete m[k];
      var top = state.scroll ? state.scroll.scrollTop : 0;
      var target = bi;
      if (nowKept) {
        for (var j = 1; j < state.res.blocks.length; j++) {
          var cand = (bi + j) % state.res.blocks.length;
          if (!isKept(cand)) { target = cand; break; }
        }
      }
      draw(true);
      if (state.scroll) state.scroll.scrollTop = top;
      markCur(target);
      if (target !== bi && state.res.blocks[target]) {
        var rows = root.querySelectorAll('.wd-row[data-b="' + target + '"]');
        if (rows.length) scrollToEl(rows[0]);
      }
      toast(nowKept ? 'Marked change as kept' : 'Unmarked kept change');
      emitReviewState();
    }

    function undoBlock(bi) {
      if (!canUndoDisk() || !state.res.blocks.length) return;
      if (bi === undefined || bi === null || isNaN(bi) || bi < 0) bi = state.cur >= 0 ? state.cur : 0;
      if (bi >= state.res.blocks.length) return;
      var blk = state.res.blocks[bi];
      state.pendingPos = { cur: bi, top: state.scroll ? state.scroll.scrollTop : 0 };
      emit('undo_block', {
        path: payload.panes[1].path,
        bStart: blk.bStart,
        bEnd: blk.bEnd,
        expected: state.res.lines[1].slice(blk.bStart, blk.bEnd),
        replacement: state.res.lines[0].slice(blk.aStart, blk.aEnd),
        absentSide: !!state.res.absent[1],
        blockIndex: bi,
        nonce: Date.now()
      });
    }

    function act(a) {
      switch (a) {
        case 'view-split': state.view = 'split'; break;
        case 'view-unified': state.view = 'unified'; break;
        case 'view-track': state.view = 'track'; break;
        case 'cycle-view': if (state.mode === 'two') state.view = state.view === 'split' ? 'unified' : state.view === 'unified' ? 'track' : 'split'; break;
        case 'wrap': state.wrap = !state.wrap; break;
        case 'ws': state.ignoreWs = !state.ignoreWs; compute(); state.cur = -1; break;
        case 'cosmetic': state.hideCosmetic = !state.hideCosmetic; if (isHiddenBlock(state.cur)) state.cur = -1; break;
        case 'outline': state.outlineOn = !state.outlineOn; break;
        case 'img-side': state.imgView = 'side'; break;
        case 'img-swipe': state.imgView = 'swipe'; break;
        case 'cb': state.cb = !state.cb; break;
        case 'theme': state.theme = state.theme === 'auto' ? 'light' : state.theme === 'light' ? 'dark' : 'auto'; break;
        case 'next': stepVisible(1); return;
        case 'prev': stepVisible(-1); return;
        case 'help': closePop(); state.helpOpen = true; root.querySelector('.wd-help').hidden = false; root.querySelector('.wd-help [data-act="help-close"]').focus(); return;
        case 'help-close': state.helpOpen = false; root.querySelector('.wd-help').hidden = true; root.focus(); return;
        case 'mnext': gotoMeaning(1); return;
        case 'mprev': gotoMeaning(-1); return;
        case 'rnext': gotoRisk(1); return;
        case 'rprev': gotoRisk(-1); return;
        case 'risks': closePop(); state.figModalRi = null; state.riskPanelOpen = true; showRiskPanel(); var rcl = root.querySelector('.wd-rpanel [data-act="rpanel-close"]'); if (rcl) rcl.focus(); return;
        case 'rpanel-close': state.figModalRi = null; state.riskPanelOpen = false; root.querySelector('.wd-rpanel').hidden = true; root.focus(); return;
        case 'meaning': closePop(); state.panelOpen = true; showPanel(); var cl = root.querySelector('.wd-mpanel [data-act="mpanel-close"]'); if (cl) cl.focus(); return;
        case 'mpanel-close': state.panelOpen = false; root.querySelector('.wd-mpanel').hidden = true; root.focus(); return;
        case 'meaning-toggle': state.meanOn = !state.meanOn; prefs.meaning = state.meanOn; closePop(); if (state.meanOn) requestModel(); break;
        case 'mdl-on': prefs.meaningModel = true; savePrefs(prefs); analyseMeaning(); break;
        case 'mdl-off':
          prefs.meaningModel = false; savePrefs(prefs);
          if (state.mean) { state.mean.items.forEach(function (it) { Meaning.applyModel(it, null); }); relayer(); }
          subscribeModel(); break;
        case 'mdl-download':
          if (!hooks.shiny) return;
          state.mdl = 'downloading'; state.mdlError = null; updatePanel();
          emit('meaning_download', Date.now()); return;
        case 'swap':
          if (state.mode !== 'two') return;
          if (hooks.shiny) { emit('swap', Date.now()); return; }
          payload.panes = [payload.panes[1], payload.panes[0]]; compute(); state.cur = -1; break;
        case 'copy': copyBlock(false); return;
        case 'restore': copyBlock(true); return;
        case 'keep': keepBlock(state.cur); return;
        case 'undo': undoBlock(state.cur); return;
        case 'undo-revert': if (hooks.shiny) emit('undo_revert', Date.now()); return;
        default: return;
      }
      persist();
      var keep = state.cur, top = state.scroll ? state.scroll.scrollTop : 0;
      draw();
      if (keep >= 0 && keep < state.res.blocks.length) goto(keep); else if (state.scroll) state.scroll.scrollTop = top;
      var f = root.querySelector('[data-act="' + a + '"]'); if (f) f.focus();
    }

    /* copy or restore the old text of the block under the floating button */
    function copyBlock(restore) {
      var fl = root.querySelector('.wd-float'), b = +fl.dataset.b, ci = +fl.dataset.ci;
      var lines = [];
      state.res.rows.forEach(function (row) {
        if (row.region !== b) return;
        var c = row.cells[ci];
        if (c.line !== null && c.kind !== 'equal') lines.push(state.res.lines[ci][c.line]);
      });
      var text = lines.join('\n');
      fl.hidden = true;
      if (restore) { emit('restore', { text: text, nonce: Date.now() }); return; }
      var done = function () { toast('Copied ' + lines.length + ' line' + (lines.length === 1 ? '' : 's')); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text); done(); }); return; }
      } catch (e) { /* fall through */ }
      legacyCopy(text); done();
    }
    function legacyCopy(text) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) { /* ignore */ }
      document.body.removeChild(ta);
    }

    /* ---------------- events ---------------- */

    root.addEventListener('click', function (e) {
      var mb = e.target.closest('.wd-mb');
      if (mb && root.contains(mb)) {
        var key = mb.parentNode.getAttribute('data-mk');
        if (state.mpop && state.mpop.key === key) closePop(); else openPop(key);
        return;
      }
      var prevPop = state.mpop;
      if (state.mpop && !e.target.closest('.wd-mpop')) closePop();
      var t = e.target.closest('[data-act]');
      if (t && root.contains(t)) {
        var a = t.getAttribute('data-act');
        if (a === 'mgo') {
          state.panelOpen = false; root.querySelector('.wd-mpanel').hidden = true;
          showItem(state.mean.items[+t.getAttribute('data-mi')]);
          return;
        }
        if (a === 'rgo') {
          state.figModalRi = null;
          state.riskPanelOpen = false; root.querySelector('.wd-rpanel').hidden = true;
          var ri = +t.getAttribute('data-ri');
          if (state.risk && state.risk.items[ri]) { state.rcur = ri; goto(state.risk.items[ri].block); }
          return;
        }
        if (a === 'rpanel-open') {
          state.figModalRi = null;
          state.riskPanelOpen = true; showRiskPanel();
          return;
        }
        if (a === 'rfilter-all' || a === 'rfilter-high') {
          state.riskFilter = a === 'rfilter-high' ? 'high' : 'all';
          showRiskPanel();
          var fb = root.querySelector('.wd-rpanel [data-act="' + a + '"]');
          if (fb) fb.focus();
          return;
        }
        if (a === 'math-preview') {
          showMathModal(+t.getAttribute('data-ri'));
          return;
        }
        if (a === 'figure-preview') {
          showFigureModal(+t.getAttribute('data-ri'));
          return;
        }
        if (a === 'fig-modal-side' || a === 'fig-modal-swipe') {
          state.figModalView = a === 'fig-modal-swipe' ? 'swipe' : 'side';
          if (state.figModalRi !== null) showFigureModal(state.figModalRi);
          var fmb = root.querySelector('.wd-rpanel [data-act="' + a + '"]');
          if (fmb) fmb.focus();
          return;
        }
        if (a === 'goto-sec') {
          var si = +t.getAttribute('data-si');
          var sec = state.outline && state.outline.sections[si];
          if (sec) {
            if (sec.firstBlock >= 0 && !isHiddenBlock(sec.firstBlock)) goto(sec.firstBlock);
            else {
              var allRows = root.querySelectorAll('.wd-row');
              if (allRows[sec.row]) scrollToEl(allRows[sec.row]);
            }
          }
          return;
        }
        if (a === 'goto-block') { goto(+t.getAttribute('data-bi')); return; }
        if (a === 'keep-block') { keepBlock(+t.getAttribute('data-bi')); return; }
        if (a === 'undo-block') { undoBlock(+t.getAttribute('data-bi')); return; }
        act(a); return;
      }
      var rpanelEl = root.querySelector('.wd-rpanel');
      if (rpanelEl && e.target === rpanelEl) { act('rpanel-close'); return; }
      var m = e.target.closest('.wd-rmark');
      if (m) {
        if (m.hasAttribute('data-mi')) { showItem(state.mean.items[+m.getAttribute('data-mi')]); return; }
        goto(+m.getAttribute('data-bi')); return;
      }
      var d = e.target.closest('.wd-dot');
      if (d) { hideHistTip(); pick(e.shiftKey || e.altKey ? 'compare' : 'base', +d.getAttribute('data-i')); return; }
      if (state.meanOn && state.mean) {
        var hit = e.target.closest('.mt, .mz');
        if (hit && root.contains(hit)) {
          var win = root.ownerDocument.defaultView;
          var sel = win && win.getSelection && win.getSelection();
          if (sel && String(sel).trim()) return;
          var it = meaningItemFromEl(hit);
          if (it) {
            var mkey = it.anchor.ci + ':' + it.anchor.line;
            if (!(prevPop && prevPop.key === mkey && prevPop.focus === it.id)) openPop(mkey, it.id);
          }
        }
      }
    });

    root.addEventListener('input', function (e) {
      if (e.target && e.target.classList && e.target.classList.contains('wd-img-range')) {
        var v = Math.max(0, Math.min(100, +e.target.value || 0));
        if (e.target.closest('.wd-rpanel')) state.figModalSplit = v;
        else state.imgSplit = v;
        var wrap = e.target.closest('.wd-img-swipe-wrap') || root;
        var over = wrap.querySelector('.wd-img-over');
        var div = wrap.querySelector('.wd-img-div');
        if (over) over.style.clipPath = 'inset(0 0 0 ' + v + '%)';
        if (div) div.style.left = v + '%';
      }
    });

    root.addEventListener('dblclick', function (e) {
      var c = e.target.closest('.wd-c[data-ci]'); if (!c) return;
      var ci = +c.getAttribute('data-ci');
      var d = state.order.indexOf(ci), pane = payload.panes[state.paneOf[d === -1 ? ci : d]];
      if (state.view !== 'split') pane = payload.panes[ci];
      if (pane && pane.editable) emit('jump', { path: pane.path, line: +c.getAttribute('data-l') + 1, nonce: Date.now() });
    });

    root.addEventListener('mouseover', function (e) {
      var dot = e.target && e.target.closest ? e.target.closest('.wd-dot') : null;
      if (dot && root.contains(dot)) showHistTip(dot);
      else if (state.htipIdx >= 0) hideHistTip();
      var inRow = e.target.closest('.wd-row.wd-inblk');
      var hb = inRow ? inRow.getAttribute('data-b') : null;
      if (hb !== state.hoverBlk) {
        if (state.hoverBlk !== undefined && state.hoverBlk !== null) {
          var prev = root.querySelector('.wd-row.wd-bstart[data-b="' + state.hoverBlk + '"]');
          if (prev) prev.classList.remove('wd-hover-blk');
        }
        state.hoverBlk = hb;
        if (hb !== null) {
          var cur = root.querySelector('.wd-row.wd-bstart[data-b="' + hb + '"]');
          if (cur) cur.classList.add('wd-hover-blk');
        }
      }
      var c = e.target.closest('.wd-c.k-old, .wd-c.k-del');
      var fl = root.querySelector('.wd-float'); if (!fl) return;
      if (!c) { if (!e.target.closest('.wd-float')) fl.hidden = true; return; }
      var row = c.closest('.wd-row'); if (!row || row.getAttribute('data-b') === null) return;
      var rr = c.getBoundingClientRect(), base = root.getBoundingClientRect();
      fl.dataset.b = row.getAttribute('data-b');
      fl.dataset.ci = c.getAttribute('data-ci');
      fl.style.top = (rr.top - base.top + 2) + 'px';
      fl.style.left = (rr.right - base.left - 8) + 'px';
      fl.hidden = false;
    });

    root.addEventListener('mouseout', function (e) {
      var dot = e.target && e.target.closest ? e.target.closest('.wd-dot') : null;
      if (dot && (!e.relatedTarget || !dot.contains(e.relatedTarget))) hideHistTip();
    });

    root.addEventListener('focusin', function (e) {
      var dot = e.target && e.target.closest ? e.target.closest('.wd-dot') : null;
      if (dot && root.contains(dot)) showHistTip(dot);
    });

    root.addEventListener('focusout', function (e) {
      if (e.target && e.target.closest && e.target.closest('.wd-dot')) hideHistTip();
    });

    root.addEventListener('scroll', hideHistTip, true);
    var viewWin = root.ownerDocument.defaultView;
    if (viewWin) viewWin.addEventListener('scroll', hideHistTip, true);

    // dragging history handles
    root.addEventListener('pointerdown', function (e) {
      hideHistTip();
      var hd = e.target.closest('.wd-handle'); if (!hd) return;
      e.preventDefault();
      var track = root.querySelector('.wd-track'), side = hd.getAttribute('data-side');
      var n = state.histItems.length;
      hd.setPointerCapture && hd.setPointerCapture(e.pointerId);
      function at(ev) {
        var r = track.getBoundingClientRect();
        var f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        return Math.round(f * (n - 1));
      }
      function move(ev) { hd.style.left = pos(at(ev), n) + '%'; }
      function up(ev) {
        hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up);
        pick(side, at(ev));
      }
      hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up);
    });

    function onKey(e) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      var tg = e.target, tag = tg && tg.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
      if (keyOwner(tg) !== root) return;                    // another widget, or none chosen yet
      var k = e.key, map = { n: 'next', j: 'next', p: 'prev', k: 'prev', u: 'cycle-view', w: 'wrap', i: 'ws', f: 'cosmetic', o: 'outline', c: 'cb', d: 'theme', s: 'swap', '?': 'help', m: 'mnext', M: 'mprev', r: 'rnext', R: 'rprev', a: 'keep', x: 'undo', z: 'undo-revert' };
      if (k === 'Escape') {
        var help = root.querySelector('.wd-help');
        if (help && !help.hidden) { act('help-close'); e.preventDefault(); return; }
        var panel = root.querySelector('.wd-mpanel');
        if (panel && !panel.hidden) { act('mpanel-close'); e.preventDefault(); return; }
        var rpanel = root.querySelector('.wd-rpanel');
        if (rpanel && !rpanel.hidden) { act('rpanel-close'); e.preventDefault(); return; }
        if (state.mpop) { var back = state.mpop.key; closePop(); var bb = root.querySelector('.wd-mslot[data-mk="' + back + '"] .wd-mb'); if (bb) bb.focus(); e.preventDefault(); return; }
        var htip = root.querySelector('.wd-htip');
        if (htip && !htip.hidden) { hideHistTip(); e.preventDefault(); return; }
        emit('close', Date.now()); return;
      }
      if (k === '[') { stepHistory('base', -1); e.preventDefault(); return; }
      if (k === ']') { stepHistory('base', 1); e.preventDefault(); return; }
      if (k === '{') { stepHistory('compare', -1); e.preventDefault(); return; }
      if (k === '}') { stepHistory('compare', 1); e.preventDefault(); return; }
      if (map[k]) { e.preventDefault(); act(map[k]); }
    }
    root.ownerDocument.addEventListener('keydown', onKey);

    var mq = root.ownerDocument.defaultView.matchMedia ? root.ownerDocument.defaultView.matchMedia('(prefers-color-scheme: dark)') : null;
    function onScheme() { if (state.theme === 'auto') { root.classList.remove('wd-theme-light', 'wd-theme-dark'); root.classList.add(themeClass()); } }
    if (mq && mq.addEventListener) mq.addEventListener('change', onScheme);

    setup(payload);

    return {
      update: function (p) { setup(p); },
      resize: function () { sizeColumns(); },
      state: state,
      act: act,
      goto: goto,
      notify: function (msg) { if (msg) toast(msg); },
      // the R session reports how a model download went
      meaningStatus: function (msg) {
        state.mdl = null;
        if (msg && msg.status === 'ready') {
          payload.meaning = payload.meaning || {};
          payload.meaning.status = 'ready';
          if (msg.base) payload.meaning.base = msg.base;
          state.mdlError = null;
          prefs.meaningModel = true; savePrefs(prefs);
          analyseMeaning();
          redraw();
          toast('Meaning model downloaded');
        } else {
          state.mdlError = (msg && msg.message) || 'unknown error';
          updatePanel();
        }
      },
      destroy: function () {
        if (state.unsub) { state.unsub(); state.unsub = null; }
        clearTimeout(state.redrawTimer);
        root.ownerDocument.removeEventListener('keydown', onKey);
        if (viewWin) viewWin.removeEventListener('scroll', hideHistTip, true);
        INSTANCES = INSTANCES.filter(function (r) { return r !== root; });
        if (ACTIVE === root) ACTIVE = null;
        if (mq && mq.removeEventListener) mq.removeEventListener('change', onScheme);
        el.innerHTML = '';
      }
    };
  }

  root.Worddiff = { render: render, lineHtml: lineHtml };
})(typeof self !== 'undefined' ? self : this);
