/*
 * worddiff risk flags: citation verification against .bib keys, cross-reference
 * checks, executable code-chunk and inline-code edits, YAML header changes,
 * math/equation edits, Markdown tables, figures, footnotes, callouts and
 * Quarto shortcodes.
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * Plain ES5 UMD module; works in browsers and in Node (for tests).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorddiffRisk = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DOC_LANGS = { quarto: 1, markdown: 1, latex: 1 };
  var XREF_PREFIX = /^(?:fig|tbl|sec|eq|lst|thm|lem|cor|prp|cnj|def|exm|exr|alg)-/i;
  var EXEC_OPT_YAML = /^#\|\s*(eval|error|cache|freeze|include)\s*:/i;
  var EXEC_OPT_HDR = /\b(eval|error|cache|include)\s*=/i;
  var YAML_CRIT_KEYS = {
    execute: 1, eval: 1, freeze: 1, cache: 1, error: 1,
    bibliography: 1, csl: 1, engine: 1, filters: 1
  };
  var MATH_ENV_RE = /\\begin\{(equation|align|gather|multline|eqnarray)(\*?)\}/;
  var PIPE_ROW_RE = /^\s*\|.*\|\s*$/;
  var PIPE_SEP_RE = /^\s*\|[\s:|-]+\|\s*$/;
  var CALLOUT_RE = /^\s*:{3,}\s*\{\s*\.callout-([a-z]+)/i;
  var SHORTCODE_HIGH = { include: 1, embed: 1 };

  function toArray(x) {
    if (!x) return [];
    return Array.isArray(x) ? x : [String(x)];
  }

  function stripInlineCode(line) {
    return line.replace(/`+[^`]*`+/g, ' ');
  }

  function stripLatexComment(line) {
    var i = line.search(/(^|[^\\])%/);
    return i >= 0 ? line.slice(0, i + (line.charAt(i) === '%' ? 0 : 1)) : line;
  }

  function isEscaped(str, idx) {
    var bs = 0;
    for (var i = idx - 1; i >= 0 && str.charAt(i) === '\\'; i--) bs++;
    return (bs % 2) === 1;
  }

  function parseChunkHeader(info) {
    var m = /^\{\s*([A-Za-z][A-Za-z0-9_.-]*)(?:[\s,]+([^}]*))?\}/.exec(info.trim());
    if (!m) return null;
    var lang = m[1].toLowerCase();
    var rest = (m[2] || '').trim();
    var label = '';
    if (rest) {
      var first = rest.split(',')[0].trim();
      if (first && first.indexOf('=') < 0) label = first;
    }
    return { lang: lang, label: label, raw: info.trim() };
  }

  function chunkName(ch) {
    if (!ch) return 'code chunk';
    return ch.label ? ch.lang + ': ' + ch.label : ch.lang;
  }

  function isYamlCriticalKey(keyPath) {
    var parts = keyPath.toLowerCase().split('.');
    for (var i = 0; i < parts.length; i++) {
      if (YAML_CRIT_KEYS[parts[i]]) return true;
    }
    return false;
  }

  function extractFootnotes(cleanLine) {
    var defs = [], refs = [], m;
    m = /^\[\^([^\]]+)\]:/.exec(cleanLine);
    if (m) defs.push(m[1]);
    var refRe = /\[\^([^\]]+)\](?!:)/g;
    while ((m = refRe.exec(cleanLine)) !== null) {
      refs.push(m[1]);
    }
    return { defs: defs, refs: refs };
  }

  /* Track multiline display math blocks during scanDoc. Returns updated state. */
  function stepMultilineMath(state, rawLine, i, mathBlocks, lang) {
    var line = lang === 'latex' ? stripLatexComment(rawLine) : rawLine;
    var m, idx, closeIdx, before, after;

    if (state.cur) {
      var cur = state.cur;
      mathBlocks[i] = cur;
      closeIdx = -1;
      if (cur.type === '$$') {
        idx = line.indexOf('$$');
        while (idx >= 0 && isEscaped(line, idx)) idx = line.indexOf('$$', idx + 2);
        if (idx >= 0) closeIdx = idx;
      } else if (cur.type === '\\[') {
        idx = line.indexOf('\\]');
        if (idx >= 0) closeIdx = idx;
      } else {
        idx = line.indexOf('\\end{' + cur.env + '}');
        if (idx >= 0) closeIdx = idx;
      }
      if (closeIdx >= 0) {
        before = line.slice(0, closeIdx);
        if (before.trim()) cur.lines.push(before);
        cur.tex = cur.lines.join('\n').trim();
        cur.end = i;
        state.cur = null;
      } else {
        cur.lines.push(line);
      }
      return;
    }

    // Check opening of multiline $$ block
    m = /^\s*\$\$/.exec(line);
    if (m) {
      after = line.slice(m[0].length);
      idx = after.indexOf('$$');
      while (idx >= 0 && isEscaped(after, idx)) idx = after.indexOf('$$', idx + 2);
      if (idx < 0) {
        state.cur = { type: '$$', start: i, end: i, lines: after.trim() ? [after] : [], tex: '' };
        mathBlocks[i] = state.cur;
        return;
      }
    }

    // Check opening of multiline \[ ... \]
    idx = line.indexOf('\\[');
    if (idx >= 0 && !isEscaped(line, idx)) {
      after = line.slice(idx + 2);
      if (after.indexOf('\\]') < 0) {
        state.cur = { type: '\\[', start: i, end: i, lines: after.trim() ? [after] : [], tex: '' };
        mathBlocks[i] = state.cur;
        return;
      }
    }

    // Check opening of multiline \begin{equation|align|gather|eqnarray}
    m = MATH_ENV_RE.exec(line);
    if (m) {
      var env = m[1] + m[2];
      after = line.slice(m.index + m[0].length);
      if (after.indexOf('\\end{' + env + '}') < 0) {
        state.cur = { type: 'env', env: env, start: i, end: i, lines: after.trim() ? [after] : [], tex: '' };
        mathBlocks[i] = state.cur;
        return;
      }
    }
  }

  function stripHtmlComments(line, state) {
    var out = '', i = 0, n = line.length, sawComment = false;
    while (i < n) {
      if (state.inComment) {
        sawComment = true;
        var end = line.indexOf('-->', i);
        if (end < 0) return { text: out, allComment: !out.trim() };
        state.inComment = false;
        out += ' ';
        i = end + 3;
        continue;
      }
      var ch = line.charAt(i);
      if (ch === '`') {
        var ticks = 1;
        while (i + ticks < n && line.charAt(i + ticks) === '`') ticks++;
        var delim = line.slice(i, i + ticks);
        var close = line.indexOf(delim, i + ticks);
        if (close >= 0) {
          out += line.slice(i, close + ticks);
          i = close + ticks;
          continue;
        }
        out += delim;
        i += ticks;
        continue;
      }
      if (ch === '<' && line.slice(i, i + 4) === '<!--') {
        sawComment = true;
        var cEnd = line.indexOf('-->', i + 4);
        if (cEnd < 0) {
          state.inComment = true;
          return { text: out, allComment: !out.trim() };
        }
        out += ' ';
        i = cEnd + 3;
        continue;
      }
      out += ch;
      i++;
    }
    return { text: out, allComment: sawComment && !out.trim() };
  }

  /* Scan all lines of a document to classify prose vs chunks and collect
     all defined labels, cross-references, YAML keys, multiline math and footnotes. */
  function scanDoc(lines, lang) {
    var kinds = new Array(lines.length);
    var chunks = new Array(lines.length);
    var yamlKeys = new Array(lines.length);
    var mathBlocks = new Array(lines.length);
    var cleanLines = lines.slice();
    var labels = Object.create(null);
    var lineLabels = [];
    var allXrefs = Object.create(null);
    var footnoteDefs = Object.create(null);
    var allFootnoteRefs = Object.create(null);
    var lineFootnoteDefs = [];
    var lineFootnoteRefs = [];
    var mathState = { cur: null };
    var commentState = { inComment: false };
    var i, line, m;

    for (i = 0; i < lines.length; i++) {
      lineLabels.push([]);
      lineFootnoteDefs.push([]);
      lineFootnoteRefs.push([]);
      yamlKeys[i] = '';
    }

    if (lang === 'quarto' || lang === 'markdown') {
      var inYaml = false, yamlStack = [], blockScalarIndent = -1, fence = null, curChunk = null;
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        if (i === 0 && /^---\s*$/.test(line)) {
          inYaml = true; kinds[i] = 'yaml'; continue;
        }
        if (inYaml) {
          kinds[i] = 'yaml';
          if (/^(---|\.\.\.)\s*$/.test(line)) {
            inYaml = false;
            yamlStack = [];
            blockScalarIndent = -1;
          } else {
            if (blockScalarIndent >= 0) {
              if (/^\s*$/.test(line)) {
                if (yamlStack.length) yamlKeys[i] = yamlStack.map(function (e) { return e.key; }).join('.');
                continue;
              }
              var bsLead = /^(\s*)/.exec(line)[1].length;
              if (bsLead > blockScalarIndent) {
                if (yamlStack.length) yamlKeys[i] = yamlStack.map(function (e) { return e.key; }).join('.');
                continue;
              }
              blockScalarIndent = -1;
            }
            if (!/^\s*(?:#.*)?$/.test(line)) {
              var km = /^(\s*)([A-Za-z0-9_.-]+)\s*:(.*)$/.exec(line);
              if (km) {
                var indent = km[1].length;
                var key = km[2];
                while (yamlStack.length && yamlStack[yamlStack.length - 1].indent >= indent) {
                  yamlStack.pop();
                }
                yamlStack.push({ indent: indent, key: key });
                yamlKeys[i] = yamlStack.map(function (e) { return e.key; }).join('.');
                if (/^\s*[|>][+-]?\d*(?:\s+#.*)?$/.test(km[3])) {
                  blockScalarIndent = indent;
                }
              } else {
                var lm = /^(\s*)(-)?/.exec(line);
                var lIndent = lm ? lm[1].length : 0;
                var isList = !!(lm && lm[2]);
                while (yamlStack.length && (isList
                  ? yamlStack[yamlStack.length - 1].indent > lIndent
                  : yamlStack[yamlStack.length - 1].indent >= lIndent)) {
                  yamlStack.pop();
                }
                if (yamlStack.length) {
                  yamlKeys[i] = yamlStack.map(function (e) { return e.key; }).join('.');
                }
              }
            }
          }
          continue;
        }
        if (fence) {
          if (fence.closeRe.test(line)) {
            kinds[i] = curChunk ? 'chunk-close' : 'fence';
            chunks[i] = curChunk;
            fence = null; curChunk = null;
            continue;
          }
          if (curChunk) {
            chunks[i] = curChunk;
            if (/^\s*#\|/.test(line)) {
              kinds[i] = 'chunk-opt';
              m = /^\s*#\|\s*label\s*:\s*([^\s#]+)/i.exec(line);
              if (m) {
                var lbl = m[1].replace(/^['"]|['"]$/g, '');
                curChunk.label = lbl;
                labels[lbl] = true;
                lineLabels[i].push(lbl);
              }
            } else {
              kinds[i] = 'chunk-code';
            }
          } else {
            kinds[i] = 'fence';
          }
          continue;
        }
        if (!commentState.inComment) {
          m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
          if (m && !(m[1].charAt(0) === '`' && m[2].indexOf('`') >= 0)) {
            var fch = m[1].charAt(0), flen = m[1].length;
            fence = { ch: fch, len: flen, closeRe: new RegExp('^\\s*' + fch + '{' + flen + ',}\\s*$') };
            curChunk = parseChunkHeader(m[2] || '');
            kinds[i] = curChunk ? 'chunk-open' : 'fence';
            chunks[i] = curChunk;
            if (curChunk && curChunk.label) {
              labels[curChunk.label] = true;
              lineLabels[i].push(curChunk.label);
            }
            continue;
          }
        }
        var hc = stripHtmlComments(line, commentState);
        cleanLines[i] = hc.text;
        if (hc.allComment) {
          kinds[i] = 'comment';
          continue;
        }
        kinds[i] = 'prose';
        stepMultilineMath(mathState, hc.text, i, mathBlocks, lang);
        // Collect Pandoc/Quarto {#id} labels and LaTeX \label{...}
        var cleanLine = stripInlineCode(hc.text);
        var idRe = /\{[^{}]*#([A-Za-z0-9_:.+-]+)/g;
        while ((m = idRe.exec(cleanLine)) !== null) {
          labels[m[1]] = true;
          lineLabels[i].push(m[1]);
        }
        var lbRe = /\\label\{([^}]+)\}/g;
        while ((m = lbRe.exec(cleanLine)) !== null) {
          var lk = m[1].trim();
          if (lk) { labels[lk] = true; lineLabels[i].push(lk); }
        }
        var rx = extractLineRefs(cleanLine, lang);
        rx.xrefs.forEach(function (k) { allXrefs[k] = true; });
        var fn = extractFootnotes(cleanLine);
        fn.defs.forEach(function (id) { footnoteDefs[id] = true; lineFootnoteDefs[i].push(id); });
        fn.refs.forEach(function (id) { allFootnoteRefs[id] = true; lineFootnoteRefs[i].push(id); });
      }
      if (mathState.cur) {
        mathState.cur.tex = mathState.cur.lines.join('\n').trim();
        mathState.cur.end = lines.length - 1;
      }
      return {
        kinds: kinds, chunks: chunks, yamlKeys: yamlKeys, mathBlocks: mathBlocks,
        cleanLines: cleanLines,
        labels: labels, lineLabels: lineLabels, allXrefs: allXrefs,
        footnoteDefs: footnoteDefs, allFootnoteRefs: allFootnoteRefs,
        lineFootnoteDefs: lineFootnoteDefs, lineFootnoteRefs: lineFootnoteRefs
      };
    }

    if (lang === 'latex') {
      var inVerb = null;
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        if (inVerb) {
          kinds[i] = 'fence';
          if (line.indexOf('\\end{' + inVerb + '}') >= 0) inVerb = null;
          continue;
        }
        m = /\\begin\{(verbatim|lstlisting|minted)\}/.exec(line);
        if (m) { inVerb = m[1]; kinds[i] = 'fence'; continue; }
        kinds[i] = 'prose';
        stepMultilineMath(mathState, line, i, mathBlocks, lang);
        var cl = stripLatexComment(line);
        var lRe = /\\label\{([^}]+)\}/g;
        while ((m = lRe.exec(cl)) !== null) {
          var k = m[1].trim();
          if (k) { labels[k] = true; lineLabels[i].push(k); }
        }
        var r2 = extractLineRefs(cl, lang);
        r2.xrefs.forEach(function (xk) { allXrefs[xk] = true; });
      }
      if (mathState.cur) {
        mathState.cur.tex = mathState.cur.lines.join('\n').trim();
        mathState.cur.end = lines.length - 1;
      }
      return {
        kinds: kinds, chunks: chunks, yamlKeys: yamlKeys, mathBlocks: mathBlocks,
        cleanLines: cleanLines,
        labels: labels, lineLabels: lineLabels, allXrefs: allXrefs,
        footnoteDefs: footnoteDefs, allFootnoteRefs: allFootnoteRefs,
        lineFootnoteDefs: lineFootnoteDefs, lineFootnoteRefs: lineFootnoteRefs
      };
    }

    return null;
  }

  /* Extract citation keys and cross-reference targets from one prose line. */
  function extractLineRefs(line, lang) {
    var cites = [], xrefs = [], m;
    var s = lang === 'latex' ? stripLatexComment(line) : stripInlineCode(line);

    if (lang === 'quarto' || lang === 'markdown') {
      // Bookdown \@ref(fig:name)
      var bdRe = /\\@ref\(([^)]+)\)/g;
      while ((m = bdRe.exec(s)) !== null) {
        var bk = m[1].trim();
        if (bk) xrefs.push(bk);
      }
      // Pandoc / Quarto @key (not email addresses, not \@ref)
      var atRe = /(?:^|[\s(\[;,-])@([A-Za-z0-9_][\w:.#$%&+?~\/-]*)/g;
      while ((m = atRe.exec(s)) !== null) {
        var key = m[1].replace(/[.,;:!?)\]]+$/, '');
        if (!key) continue;
        if (XREF_PREFIX.test(key)) xrefs.push(key);
        else cites.push(key);
      }
    }

    // LaTeX citations (also valid inside Quarto/Rmd)
    var lcRe = /\\(?:cite[a-zA-Z]*|parencite|textcite|footcite|autocite|nocite)\*?(?:\[[^\]]*\])*\{([^}]+)\}/g;
    while ((m = lcRe.exec(s)) !== null) {
      m[1].split(',').forEach(function (part) {
        var k = part.trim();
        if (k) cites.push(k);
      });
    }

    // LaTeX cross-references
    var lrRe = /\\(?:ref|eqref|autoref|cref|Cref|pageref|vref)\*?\{([^}]+)\}/g;
    while ((m = lrRe.exec(s)) !== null) {
      m[1].split(',').forEach(function (part) {
        var k = part.trim();
        if (k) xrefs.push(k);
      });
    }

    return { cites: cites, xrefs: xrefs };
  }

  function hasLabel(labels, key) {
    if (labels[key]) return true;
    // Bookdown \@ref(fig:foo) / \@ref(tab:foo) matches Rmd chunk label `foo`
    var m = /^(?:fig|tab|eq|thm|lem|cor|prp|cnj|def|exm|exr):(.+)$/i.exec(key);
    if (m && labels[m[1]]) return true;
    return false;
  }

  function setOf(arr) {
    var o = Object.create(null);
    arr.forEach(function (k) { o[k] = true; });
    return o;
  }

  function setDiff(a, b) {
    var out = [], seen = Object.create(null);
    a.forEach(function (k) { if (!b[k] && !seen[k]) { seen[k] = true; out.push(k); } });
    return out;
  }

  function multisetDiff(a, b) {
    var counts = Object.create(null);
    var out = [], i, k;
    for (i = 0; i < b.length; i++) {
      k = b[i];
      counts[k] = (counts[k] || 0) + 1;
    }
    for (i = 0; i < a.length; i++) {
      k = a[i];
      if (counts[k] > 0) counts[k]--;
      else out.push(k);
    }
    return out;
  }

  function uniqueList(arr) {
    var out = [], seen = Object.create(null);
    for (var i = 0; i < arr.length; i++) {
      if (!seen[arr[i]]) { seen[arr[i]] = true; out.push(arr[i]); }
    }
    return out;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function fmtList(keys, prefix) {
    var shown = keys.slice(0, 3).map(function (k) { return (prefix || '') + k; });
    if (keys.length > 3) shown.push('+' + (keys.length - 3) + ' more');
    return shown.join(', ');
  }

  function spacesOf(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += ' ';
    return s;
  }

  /* Extract inline executable code expressions (`r ...`, `{r} ...`, `{python} ...`, etc.). */
  function extractInlineExec(line) {
    var out = [], m;
    var re = /`(?:\{(?:r|python|julia|ojs)\}|r)\s+[^`]+`/gi;
    while ((m = re.exec(line)) !== null) {
      if (m.index > 0 && line.charAt(m.index - 1) === '`') continue;
      out.push(m[0]);
    }
    return out;
  }

  /* Extract numeric literals from prose (excluding inline code spans). */
  function extractNumbers(line) {
    var clean = stripInlineCode(line);
    var out = [], m;
    var re = /\b\d+(?:[.,]\d+)?(?:%|\b)/g;
    while ((m = re.exec(clean)) !== null) out.push(m[0]);
    return out;
  }

  /* Extract single-line display and inline math expressions (plain ES5, no lookbehind). */
  function extractLineMath(rawLine, lang) {
    var work = lang === 'latex' ? stripLatexComment(rawLine) : stripInlineCode(rawLine);
    var hits = [];
    var idx, j, inner, m;

    // 1. Single-line $$...$$
    idx = 0;
    while (idx < work.length) {
      idx = work.indexOf('$$', idx);
      if (idx < 0) break;
      if (isEscaped(work, idx)) { idx += 2; continue; }
      j = work.indexOf('$$', idx + 2);
      while (j >= 0 && isEscaped(work, j)) j = work.indexOf('$$', j + 2);
      if (j < 0) break;
      inner = work.slice(idx + 2, j).trim();
      if (inner) hits.push({ index: idx, tex: inner });
      work = work.slice(0, idx) + spacesOf(j + 2 - idx) + work.slice(j + 2);
      idx = j + 2;
    }

    // 2. Single-line \begin{equation|align|gather|multline|eqnarray}...\end{...}
    var envRe = /\\begin\{(equation|align|gather|multline|eqnarray)(\*?)\}([^\n]*?)\\end\{\1\2\}/g;
    while ((m = envRe.exec(work)) !== null) {
      inner = m[3].trim();
      if (inner) hits.push({ index: m.index, tex: inner });
      work = work.slice(0, m.index) + spacesOf(m[0].length) + work.slice(m.index + m[0].length);
      envRe.lastIndex = m.index + m[0].length;
    }

    // 3. Single-line \[...\]
    idx = 0;
    while (idx < work.length) {
      idx = work.indexOf('\\[', idx);
      if (idx < 0) break;
      if (isEscaped(work, idx)) { idx += 2; continue; }
      j = work.indexOf('\\]', idx + 2);
      while (j >= 0 && isEscaped(work, j)) j = work.indexOf('\\]', j + 2);
      if (j < 0) break;
      inner = work.slice(idx + 2, j).trim();
      if (inner) hits.push({ index: idx, tex: inner });
      work = work.slice(0, idx) + spacesOf(j + 2 - idx) + work.slice(j + 2);
      idx = j + 2;
    }

    // 4. Single-line \(...\)
    idx = 0;
    while (idx < work.length) {
      idx = work.indexOf('\\(', idx);
      if (idx < 0) break;
      if (isEscaped(work, idx)) { idx += 2; continue; }
      j = work.indexOf('\\)', idx + 2);
      while (j >= 0 && isEscaped(work, j)) j = work.indexOf('\\)', j + 2);
      if (j < 0) break;
      inner = work.slice(idx + 2, j).trim();
      if (inner) hits.push({ index: idx, tex: inner });
      work = work.slice(0, idx) + spacesOf(j + 2 - idx) + work.slice(j + 2);
      idx = j + 2;
    }

    // 5. Inline $...$ (ignoring escaped \$ and currency amounts like $50, $50M, or $50 - $60)
    idx = 0;
    while (idx < work.length) {
      idx = work.indexOf('$', idx);
      if (idx < 0) break;
      if (isEscaped(work, idx)) { idx++; continue; }
      if (work.charAt(idx + 1) === '$') { idx += 2; continue; }
      j = idx + 1;
      var closed = -1;
      while (j < work.length) {
        if (work.charAt(j) === '\n') break;
        if (work.charAt(j) === '$' && !isEscaped(work, j) && work.charAt(j + 1) !== '$') {
          closed = j;
          break;
        }
        j++;
      }
      if (closed < 0) break;
      inner = work.slice(idx + 1, closed);
      var trimmed = inner.trim();
      var looksCurrency = !trimmed ||
        /^\s*\d+(?:[.,]\d+)?[kKmMbBtT]?\s*$/.test(inner) ||
        /^\s*\d+(?:[.,]\d+)?[kKmMbBtT]?-\s*$/.test(inner) ||
        (/^\s*\d+(?:[.,]\d+)?[kKmMbBtT]?(?:\s|$|[,.;:)])/.test(inner) &&
          (/\s$/.test(inner) || !/[=<>\\^_+\-*\/{}]/.test(inner)));
      if (looksCurrency) {
        idx++;
        continue;
      }
      hits.push({ index: idx, tex: trimmed });
      idx = closed + 1;
    }

    hits.sort(function (a, b) { return a.index - b.index; });
    return hits.map(function (h) { return h.tex; });
  }

  function mathOps(tex) {
    var s = tex.replace(/\\label\{[^}]*\}/g, '');
    var out = [], m;
    var re = /\\(?:leq|le|geq|ge|neq|ne|pm)(?![A-Za-z])|[<>=+\-]/g;
    while ((m = re.exec(s)) !== null) {
      var op = m[0];
      if (op === '\\leq') op = '\\le';
      else if (op === '\\geq') op = '\\ge';
      else if (op === '\\neq') op = '\\ne';
      out.push(op);
    }
    return out.join(' ');
  }

  function collectMathRange(lines, doc, from, to, lang) {
    var out = [], seenBlock = Object.create(null);
    if (from === to && from > 0 && from < lines.length &&
        doc.mathBlocks[from - 1] && doc.mathBlocks[from - 1] === doc.mathBlocks[from]) {
      if (doc.mathBlocks[from].tex) out.push(doc.mathBlocks[from].tex);
      return out;
    }
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] !== 'prose') continue;
      var mb = doc.mathBlocks[i];
      if (mb) {
        if (!seenBlock[mb.start]) {
          seenBlock[mb.start] = true;
          if (mb.tex) out.push(mb.tex);
        }
        continue;
      }
      var lm = extractLineMath(doc.cleanLines ? doc.cleanLines[i] : lines[i], lang);
      if (lm.length) out = out.concat(lm);
    }
    return out;
  }

  function isPipeRow(line) {
    if (!PIPE_ROW_RE.test(line)) return false;
    var trimmed = line.trim();
    return trimmed.length >= 2 && !isEscaped(trimmed, trimmed.length - 1);
  }

  function parsePipeRow(line) {
    var trimmed = line.trim();
    if (trimmed.charAt(0) === '|') trimmed = trimmed.slice(1);
    if (trimmed.length && trimmed.charAt(trimmed.length - 1) === '|' && !isEscaped(trimmed, trimmed.length - 1)) {
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
    var cells = [], cur = '';
    for (var i = 0; i < trimmed.length; i++) {
      if (trimmed.charAt(i) === '|' && !isEscaped(trimmed, i)) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += trimmed.charAt(i);
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function collectTableRows(lines, doc, from, to) {
    var src = doc.cleanLines || lines;
    var rows = [];
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] !== 'prose' || doc.mathBlocks[i]) continue;
      if (!isPipeRow(src[i]) || PIPE_SEP_RE.test(src[i])) continue;
      var isHeader = (i + 1 < src.length && doc.kinds[i + 1] === 'prose' && !doc.mathBlocks[i + 1] && PIPE_SEP_RE.test(src[i + 1]));
      rows.push({ cells: parsePipeRow(src[i]), isHeader: isHeader });
    }
    return rows;
  }

  function adjacentTableCols(lines, doc, from, to) {
    var src = doc.cleanLines || lines;
    var idx;
    for (idx = from - 1; idx >= 0; idx--) {
      if (doc.kinds[idx] !== 'prose' || doc.mathBlocks[idx] || !isPipeRow(src[idx])) break;
      if (!PIPE_SEP_RE.test(src[idx])) return parsePipeRow(src[idx]).length;
    }
    for (idx = to; idx < src.length; idx++) {
      if (doc.kinds[idx] !== 'prose' || doc.mathBlocks[idx] || !isPipeRow(src[idx])) break;
      if (!PIPE_SEP_RE.test(src[idx])) return parsePipeRow(src[idx]).length;
    }
    return -1;
  }

  function normImgPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');
  }

  function extractImages(lines, doc, from, to) {
    var src = doc.cleanLines || lines;
    var imgs = [], m;
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] !== 'prose') continue;
      var clean = stripInlineCode(src[i]);
      var re = /!\[([^\]]*)\]\(([^)\s]+)(?:[^)]*)\)/g;
      while ((m = re.exec(clean)) !== null) {
        imgs.push({ alt: m[1], path: m[2] });
      }
    }
    return imgs;
  }

  function extractCallouts(lines, doc, from, to) {
    var src = doc.cleanLines || lines;
    var out = [], m;
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] !== 'prose') continue;
      m = CALLOUT_RE.exec(src[i]);
      if (m) out.push(m[1].toLowerCase());
    }
    return out;
  }

  function extractShortcodes(lines, doc, from, to) {
    var src = doc.cleanLines || lines;
    var out = [], m;
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] !== 'prose') continue;
      var clean = stripInlineCode(src[i]);
      var re = /\{\{<\s*([a-zA-Z0-9_-]+)([^>]*?)>\}\}/g;
      while ((m = re.exec(clean)) !== null) {
        out.push({ name: m[1].toLowerCase(), raw: m[0].replace(/\s+/g, ' ').trim() });
      }
    }
    return out;
  }

  function collectRange(lines, doc, from, to, lang) {
    var src = doc.cleanLines || lines;
    var cites = [], xrefs = [], lbls = [], fnDefs = [], fnRefs = [];
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] === 'prose') {
        var r = extractLineRefs(src[i], lang);
        cites = cites.concat(r.cites);
        xrefs = xrefs.concat(r.xrefs);
      }
      if (doc.lineLabels[i] && doc.lineLabels[i].length) {
        lbls = lbls.concat(doc.lineLabels[i]);
      }
      if (doc.lineFootnoteDefs && doc.lineFootnoteDefs[i] && doc.lineFootnoteDefs[i].length) {
        fnDefs = fnDefs.concat(doc.lineFootnoteDefs[i]);
      }
      if (doc.lineFootnoteRefs && doc.lineFootnoteRefs[i] && doc.lineFootnoteRefs[i].length) {
        fnRefs = fnRefs.concat(doc.lineFootnoteRefs[i]);
      }
    }
    return { cites: cites, xrefs: xrefs, labels: lbls, fnDefs: fnDefs, fnRefs: fnRefs };
  }

  function analyse(res, lang, bib, assets) {
    var empty = { items: [], byBlock: Object.create(null), bibFiles: [], highCount: 0 };
    if (!res || !res.blocks || !res.blocks.length || !DOC_LANGS[lang]) return empty;
    if (res.lines.length < 2) return empty;

    var baseLines = res.lines[0] || [], sideLines = res.lines[1] || [];
    var oldDoc = scanDoc(baseLines, lang);
    var newDoc = scanDoc(sideLines, lang);
    if (!oldDoc || !newDoc) return empty;

    var bibKeys = toArray(bib && bib.keys);
    var bibFiles = toArray(bib && bib.files);
    var hasBib = bibFiles.length > 0 || bibKeys.length > 0;
    var bibSet = setOf(bibKeys);
    var bibDesc = bibFiles.length ? bibFiles.join(', ') : 'bibliography';

    var missingImgList = toArray(assets && assets.missingImages);
    var missingImgSet = Object.create(null);
    missingImgList.forEach(function (p) {
      missingImgSet[p] = true;
      missingImgSet[normImgPath(p)] = true;
    });

    var previewsMap = (assets && assets.previews && typeof assets.previews === 'object') ? assets.previews : null;
    var previewNormMap = Object.create(null);
    if (previewsMap) {
      Object.keys(previewsMap).forEach(function (k) {
        if (previewsMap[k]) previewNormMap[normImgPath(k)] = previewsMap[k];
      });
    }
    function lookupPreview(p) {
      if (!previewsMap || !p) return null;
      if (previewsMap[p]) return previewsMap[p];
      var np = normImgPath(p);
      return previewNormMap[np] || null;
    }
    function buildFigureMeta(oldPath, newPath) {
      var oldP = oldPath || null;
      var newP = newPath || null;
      var prevOld = lookupPreview(oldP);
      var prevNew = lookupPreview(newP);
      var oldSrc = null, newSrc = null, oldBytes = null, newBytes = null;
      if (oldP && newP && normImgPath(oldP) === normImgPath(newP)) {
        var pv = prevNew || prevOld;
        if (pv) {
          oldSrc = pv.base || null;
          oldBytes = pv.baseBytes || null;
          newSrc = pv.compare || null;
          newBytes = pv.compareBytes || null;
        }
      } else {
        if (prevOld) {
          oldSrc = prevOld.base || prevOld.compare || null;
          oldBytes = prevOld.base ? (prevOld.baseBytes || null) : (prevOld.compareBytes || null);
        }
        if (prevNew) {
          newSrc = prevNew.compare || prevNew.base || null;
          newBytes = prevNew.compare ? (prevNew.compareBytes || null) : (prevNew.baseBytes || null);
        }
        if (!oldSrc && prevNew && prevNew.base && !oldP) {
          oldSrc = prevNew.base;
          oldBytes = prevNew.baseBytes || null;
        }
      }
      if (!oldSrc && !newSrc) return null;
      return {
        oldPath: oldP,
        newPath: newP,
        oldSrc: oldSrc,
        newSrc: newSrc,
        oldBytes: oldBytes,
        newBytes: newBytes
      };
    }

    var items = [], byBlock = Object.create(null);
    function push(bi, row, line, kind, severity, title, detail, extra) {
      var it = { id: items.length, block: bi, row: row, line: line,
                 kind: kind, severity: severity, title: title, detail: detail };
      if (extra) {
        Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
      }
      items.push(it);
      (byBlock[bi] = byBlock[bi] || []).push(it);
    }

    res.blocks.forEach(function (blk, bi) {
      if (blk.aStart === undefined || blk.bStart === undefined) return;
      var lineNum = blk.bEnd > blk.bStart ? blk.bStart + 1 : (blk.aEnd > blk.aStart ? blk.aStart + 1 : 1);
      var oldR = collectRange(baseLines, oldDoc, blk.aStart, blk.aEnd, lang);
      var newR = collectRange(sideLines, newDoc, blk.bStart, blk.bEnd, lang);

      // 1. Citations
      var oldC = setOf(oldR.cites), newC = setOf(newR.cites);
      var addedC = setDiff(newR.cites, oldC);
      var removedC = setDiff(oldR.cites, newC);
      if (addedC.length) {
        if (hasBib) {
          var missing = addedC.filter(function (k) { return !bibSet[k]; });
          var valid = addedC.filter(function (k) { return !!bibSet[k]; });
          if (missing.length) {
            push(bi, blk.row, lineNum, 'citation', 'high',
              (missing.length === 1 ? 'Missing citation: ' : 'Missing citations: ') + fmtList(missing, '@'),
              'Not found in ' + bibDesc);
          }
          if (valid.length) {
            push(bi, blk.row, lineNum, 'citation', 'warn',
              (valid.length === 1 ? 'Citation added: ' : 'Citations added: ') + fmtList(valid, '@'),
              'Present in ' + bibDesc + '; check that it supports this claim');
          }
        } else {
          push(bi, blk.row, lineNum, 'citation', 'warn',
            (addedC.length === 1 ? 'Citation added: ' : 'Citations added: ') + fmtList(addedC, '@'),
            'No .bib file found to verify keys');
        }
      }
      if (removedC.length) {
        push(bi, blk.row, lineNum, 'citation', 'warn',
          (removedC.length === 1 ? 'Citation removed: ' : 'Citations removed: ') + fmtList(removedC, '@'),
          'Check that this reference was not dropped unintentionally');
      }

      // 2. Cross-references & removed labels
      var oldX = setOf(oldR.xrefs), newX = setOf(newR.xrefs);
      var addedX = setDiff(newR.xrefs, oldX);
      if (addedX.length) {
        var broken = addedX.filter(function (k) { return !hasLabel(newDoc.labels, k); });
        var okX = addedX.filter(function (k) { return hasLabel(newDoc.labels, k); });
        var pfx = lang === 'latex' ? '' : '@';
        if (broken.length) {
          push(bi, blk.row, lineNum, 'xref', 'high',
            (broken.length === 1 ? 'Broken cross-reference: ' : 'Broken cross-references: ') + fmtList(broken, pfx),
            'No matching label defined in this document');
        }
        if (okX.length && setDiff(oldR.xrefs, newX).length) {
          push(bi, blk.row, lineNum, 'xref', 'warn',
            'Cross-reference changed to ' + fmtList(okX, pfx),
            'Verify the target figure, table or section');
        }
      }

      var newLSet = setOf(newR.labels);
      var removedL = setDiff(oldR.labels, newLSet).filter(function (k) {
        if (newDoc.labels[k]) return false;
        // Check if any xref in the new document targets this removed label
        return Object.keys(newDoc.allXrefs).some(function (xk) {
          if (xk === k) return true;
          var m = /^(?:fig|tab|eq|thm|lem|cor|prp|cnj|def|exm|exr):(.+)$/i.exec(xk);
          return !!(m && m[1] === k);
        });
      });
      if (removedL.length) {
        push(bi, blk.row, lineNum, 'xref', 'high',
          (removedL.length === 1 ? 'Removed label still referenced: ' : 'Removed labels still referenced: ') + fmtList(removedL),
          'Another part of this document still points to it');
      }

      // 3. Executable code chunks (Quarto / R Markdown / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        var touched = Object.create(null), names = [], execOpt = false;
        function inspectChunkRange(lines, doc, from, to) {
          for (var i = from; i < to; i++) {
            var kd = doc.kinds[i], ch = doc.chunks[i];
            if (!ch) continue;
            var nm = chunkName(ch);
            if (!touched[nm]) { touched[nm] = true; names.push(nm); }
            if (kd === 'chunk-opt' && EXEC_OPT_YAML.test(lines[i].trim())) execOpt = true;
            if (kd === 'chunk-open' && EXEC_OPT_HDR.test(lines[i])) execOpt = true;
          }
        }
        inspectChunkRange(baseLines, oldDoc, blk.aStart, blk.aEnd);
        inspectChunkRange(sideLines, newDoc, blk.bStart, blk.bEnd);
        if (names.length) {
          if (execOpt) {
            push(bi, blk.row, lineNum, 'chunk', 'high',
              'Chunk execution option changed (' + names.slice(0, 2).join(', ') + ')',
              'Check eval, cache, include or error options');
          } else {
            push(bi, blk.row, lineNum, 'chunk', 'warn',
              'Code chunk edited (' + names.slice(0, 2).join(', ') + ')',
              'Executable code inside a document chunk was modified');
          }
        }
      }

      // 4. Inline executable code guard (Quarto / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        var oldInline = [], newInline = [], oldNums = [], newNums = [], li;
        var oldSrc = oldDoc.cleanLines || baseLines, newSrc = newDoc.cleanLines || sideLines;
        for (li = blk.aStart; li < blk.aEnd; li++) {
          if (oldDoc.kinds[li] !== 'prose') continue;
          oldInline = oldInline.concat(extractInlineExec(oldSrc[li]));
          oldNums = oldNums.concat(extractNumbers(oldSrc[li]));
        }
        for (li = blk.bStart; li < blk.bEnd; li++) {
          if (newDoc.kinds[li] !== 'prose') continue;
          newInline = newInline.concat(extractInlineExec(newSrc[li]));
          newNums = newNums.concat(extractNumbers(newSrc[li]));
        }
        var removedInline = uniqueList(multisetDiff(oldInline, newInline));
        var addedInline = uniqueList(multisetDiff(newInline, oldInline));
        if (removedInline.length && newInline.length < oldInline.length) {
          var newLitNums = multisetDiff(newNums, oldNums);
          if (newLitNums.length) {
            push(bi, blk.row, lineNum, 'inline', 'high',
              'Inline code replaced with hardcoded value',
              'Dynamic expression removed (' + fmtList(removedInline) + ') and a literal number was introduced');
          } else {
            push(bi, blk.row, lineNum, 'inline', 'high',
              'Inline code expression removed',
              fmtList(removedInline));
          }
        } else if (addedInline.length) {
          push(bi, blk.row, lineNum, 'inline', 'warn',
            'Inline code expression edited',
            fmtList(addedInline));
        }
      }

      // 5. YAML front-matter & execution-policy diff (Quarto / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        var yamlKeySeen = Object.create(null), yamlTouched = [];
        function collectYamlKeys(doc, from, to) {
          for (var i = from; i < to; i++) {
            if (doc.kinds[i] !== 'yaml') continue;
            var k = doc.yamlKeys[i];
            if (k && !yamlKeySeen[k]) {
              yamlKeySeen[k] = true;
              yamlTouched.push(k);
            }
          }
        }
        collectYamlKeys(oldDoc, blk.aStart, blk.aEnd);
        collectYamlKeys(newDoc, blk.bStart, blk.bEnd);
        if (yamlTouched.length) {
          var critYaml = yamlTouched.some(isYamlCriticalKey);
          if (critYaml) {
            push(bi, blk.row, lineNum, 'yaml', 'high',
              'YAML execution/header setting changed (' + fmtList(yamlTouched) + ')',
              'Header change affects document execution or references');
          } else {
            push(bi, blk.row, lineNum, 'yaml', 'warn',
              'YAML front matter changed (' + fmtList(yamlTouched) + ')',
              'Document metadata edited');
          }
        }
      }

      // 6. Math / LaTeX equation changes (Quarto / Markdown / LaTeX)
      var oldMath = collectMathRange(baseLines, oldDoc, blk.aStart, blk.aEnd, lang);
      var newMath = collectMathRange(sideLines, newDoc, blk.bStart, blk.bEnd, lang);
      if ((oldMath.length || newMath.length) && !arraysEqual(oldMath, newMath)) {
        var pStart = 0;
        while (pStart < oldMath.length && pStart < newMath.length && oldMath[pStart] === newMath[pStart]) pStart++;
        var oEnd = oldMath.length, nEnd = newMath.length;
        while (oEnd > pStart && nEnd > pStart && oldMath[oEnd - 1] === newMath[nEnd - 1]) {
          oEnd--;
          nEnd--;
        }
        var diffOldM = oldMath.slice(pStart, oEnd);
        var diffNewM = newMath.slice(pStart, nEnd);
        var signChanged = false;
        if (diffOldM.length && diffNewM.length) {
          var oldOpsSig = diffOldM.map(mathOps).join(' | ');
          var newOpsSig = diffNewM.map(mathOps).join(' | ');
          signChanged = oldOpsSig !== newOpsSig;
        }
        var mathSev = signChanged ? 'high' : 'warn';
        push(bi, blk.row, lineNum, 'math', mathSev,
          mathSev === 'high' ? 'Equation sign or relation changed' : 'Equation edited',
          'Click to preview old and new equation',
          { math: { old: diffOldM[0] || '', new: diffNewM[0] || '' } });
      }

      // 7. Markdown / Quarto pipe-table changes (Quarto / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        var oldRows = collectTableRows(baseLines, oldDoc, blk.aStart, blk.aEnd);
        var newRows = collectTableRows(sideLines, newDoc, blk.bStart, blk.bEnd);
        if (oldRows.length || newRows.length) {
          var structChanged = false;
          var oldHdrs = oldRows.filter(function (r) { return r.isHeader; });
          var newHdrs = newRows.filter(function (r) { return r.isHeader; });
          if (oldHdrs.length !== newHdrs.length) {
            structChanged = true;
          } else {
            for (var hi = 0; hi < oldHdrs.length; hi++) {
              if (!arraysEqual(oldHdrs[hi].cells, newHdrs[hi].cells)) {
                structChanged = true;
                break;
              }
            }
          }
          if (!structChanged) {
            var refCols = -1;
            if (oldRows.length) refCols = oldRows[0].cells.length;
            else refCols = adjacentTableCols(sideLines, newDoc, blk.bStart, blk.bEnd);
            if (refCols < 0 && newRows.length) refCols = newRows[0].cells.length;
            var allTableRows = oldRows.concat(newRows);
            for (var ri = 0; ri < allTableRows.length; ri++) {
              if (allTableRows[ri].cells.length !== refCols) {
                structChanged = true;
                break;
              }
            }
          }
          if (structChanged) {
            push(bi, blk.row, lineNum, 'table', 'high',
              'Table structure changed',
              'Columns or header row modified');
          } else {
            var nCells = 0, nNums = 0;
            var maxRows = Math.max(oldRows.length, newRows.length);
            for (var tr = 0; tr < maxRows; tr++) {
              var oc = oldRows[tr] ? oldRows[tr].cells : [];
              var nc = newRows[tr] ? newRows[tr].cells : [];
              var maxCols = Math.max(oc.length, nc.length);
              for (var tc = 0; tc < maxCols; tc++) {
                var ov = tc < oc.length ? oc[tc] : '';
                var nv = tc < nc.length ? nc[tc] : '';
                if (ov !== nv) {
                  nCells++;
                  if (/\d/.test(ov) || /\d/.test(nv)) nNums++;
                }
              }
            }
            if (nCells > 0) {
              push(bi, blk.row, lineNum, 'table', 'warn',
                'Table cells edited (' + nCells + (nCells === 1 ? ' cell' : ' cells') + (nNums ? ', ' + nNums + ' numeric' : '') + ')',
                'Verify table values and alignment');
            }
          }
        }
      }

      // 8. Figure links, captions & missing images (Quarto / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        var oldImgs = extractImages(baseLines, oldDoc, blk.aStart, blk.aEnd);
        var newImgs = extractImages(sideLines, newDoc, blk.bStart, blk.bEnd);
        if (oldImgs.length || newImgs.length) {
          var oldPaths = oldImgs.map(function (img) { return img.path; });
          var newPaths = newImgs.map(function (img) { return img.path; });
          var removedPaths = setDiff(oldPaths, setOf(newPaths));
          var missingFound = [], missingSeen = Object.create(null);
          newImgs.forEach(function (img) {
            if ((missingImgSet[img.path] || missingImgSet[normImgPath(img.path)]) && !missingSeen[img.path]) {
              missingSeen[img.path] = true;
              missingFound.push(img.path);
            }
          });
          if (missingFound.length) {
            missingFound.forEach(function (p, mi) {
              var oldCand = removedPaths[mi] || removedPaths[0] || null;
              var missFig = buildFigureMeta(oldCand, p);
              push(bi, blk.row, lineNum, 'figure', 'high',
                'Missing image file: ' + p,
                'Image path not found on disk',
                missFig ? { figure: missFig } : null);
            });
          } else {
            if (!arraysEqual(oldPaths, newPaths)) {
              var changedPaths = setDiff(newPaths, setOf(oldPaths));
              var showPath = changedPaths.length ? changedPaths[0] : (newPaths[0] || oldPaths[0]);
              var oldRefPath = removedPaths.length ? removedPaths[0] : (oldPaths[0] || null);
              var newRefPath = changedPaths.length ? changedPaths[0] : (newPaths[0] || null);
              var chgFig = buildFigureMeta(oldRefPath, newRefPath);
              push(bi, blk.row, lineNum, 'figure', 'warn',
                'Figure image changed: ' + showPath,
                'Verify updated figure file',
                chgFig ? { figure: chgFig } : null);
            } else {
              var oldAlts = oldImgs.map(function (img) { return img.alt; });
              var newAlts = newImgs.map(function (img) { return img.alt; });
              if (!arraysEqual(oldAlts, newAlts)) {
                var capPath = newPaths[0];
                for (var ci = 0; ci < newImgs.length; ci++) {
                  if (oldAlts[ci] !== newAlts[ci]) { capPath = newPaths[ci]; break; }
                }
                var capFig = buildFigureMeta(capPath, capPath);
                push(bi, blk.row, lineNum, 'figure', 'warn',
                  'Figure caption/alt text edited',
                  capPath,
                  capFig ? { figure: capFig } : null);
              } else if (previewsMap) {
                uniqueList(newPaths).forEach(function (up) {
                  var pv = lookupPreview(up);
                  if (pv && pv.base && pv.compare && pv.base !== pv.compare) {
                    var updFig = buildFigureMeta(up, up);
                    if (updFig) {
                      push(bi, blk.row, lineNum, 'figure', 'warn',
                        'Figure image updated: ' + up,
                        'Image file changed between versions',
                        { figure: updFig });
                    }
                  }
                });
              }
            }
          }
        }
      }

      // 9. Footnotes, callouts & Quarto shortcodes (Quarto / Markdown)
      if (lang === 'quarto' || lang === 'markdown') {
        // 9a. Footnotes
        var addedFnRefs = setDiff(newR.fnRefs, setOf(oldR.fnRefs));
        addedFnRefs.forEach(function (id) {
          if (!newDoc.footnoteDefs[id]) {
            push(bi, blk.row, lineNum, 'footnote', 'high',
              'Undefined footnote: [^' + id + ']',
              'No matching footnote definition found');
          }
        });
        var removedFnDefs = setDiff(oldR.fnDefs, setOf(newR.fnDefs));
        removedFnDefs.forEach(function (id) {
          if (!newDoc.footnoteDefs[id] && newDoc.allFootnoteRefs[id]) {
            push(bi, blk.row, lineNum, 'footnote', 'high',
              'Removed footnote still referenced: [^' + id + ']',
              'Still referenced elsewhere in the document');
          }
        });

        // 9b. Callouts
        var oldCallouts = extractCallouts(baseLines, oldDoc, blk.aStart, blk.aEnd);
        var newCallouts = extractCallouts(sideLines, newDoc, blk.bStart, blk.bEnd);
        if ((oldCallouts.length || newCallouts.length) && !arraysEqual(oldCallouts, newCallouts)) {
          var cTitle, cDetail;
          if (oldCallouts.length && newCallouts.length) {
            var fromType = oldCallouts[0], toType = newCallouts[0];
            for (var coi = 0; coi < Math.min(oldCallouts.length, newCallouts.length); coi++) {
              if (oldCallouts[coi] !== newCallouts[coi]) {
                fromType = oldCallouts[coi];
                toType = newCallouts[coi];
                break;
              }
            }
            cTitle = 'Callout changed (' + fromType + ' -> ' + toType + ')';
            cDetail = 'Quarto callout type modified';
          } else if (newCallouts.length) {
            cTitle = 'Callout changed (added ' + fmtList(newCallouts) + ')';
            cDetail = 'Quarto callout block added';
          } else {
            cTitle = 'Callout changed (removed ' + fmtList(oldCallouts) + ')';
            cDetail = 'Quarto callout block removed';
          }
          push(bi, blk.row, lineNum, 'callout', 'warn', cTitle, cDetail);
        }

        // 9c. Quarto shortcodes
        var oldSC = extractShortcodes(baseLines, oldDoc, blk.aStart, blk.aEnd);
        var newSC = extractShortcodes(sideLines, newDoc, blk.bStart, blk.bEnd);
        if (oldSC.length || newSC.length) {
          var oldSCRaws = oldSC.map(function (s) { return s.raw; });
          var newSCRaws = newSC.map(function (s) { return s.raw; });
          var addedSCRaws = setOf(multisetDiff(newSCRaws, oldSCRaws));
          var removedSCRaws = setOf(multisetDiff(oldSCRaws, newSCRaws));
          var highSCNames = [], warnSCNames = [];
          var highSCSeen = Object.create(null), warnSCSeen = Object.create(null);
          function recordSC(sc, diffSet) {
            if (!diffSet[sc.raw]) return;
            if (SHORTCODE_HIGH[sc.name]) {
              if (!highSCSeen[sc.name]) { highSCSeen[sc.name] = true; highSCNames.push(sc.name); }
            } else {
              if (!warnSCSeen[sc.name]) { warnSCSeen[sc.name] = true; warnSCNames.push(sc.name); }
            }
          }
          newSC.forEach(function (sc) { recordSC(sc, addedSCRaws); });
          oldSC.forEach(function (sc) { recordSC(sc, removedSCRaws); });
          highSCNames.forEach(function (name) {
            push(bi, blk.row, lineNum, 'shortcode', 'high',
              'Shortcode changed: {{< ' + name + ' >}}',
              'Included or embedded content changed');
          });
          warnSCNames.forEach(function (name) {
            push(bi, blk.row, lineNum, 'shortcode', 'warn',
              'Shortcode edited: {{< ' + name + ' >}}',
              'Quarto shortcode modified');
          });
        }
      }
    });

    var highCount = items.filter(function (it) { return it.severity === 'high'; }).length;
    return { items: items, byBlock: byBlock, bibFiles: bibFiles, highCount: highCount };
  }

  return {
    analyse: analyse,
    _internal: {
      scanDoc: scanDoc,
      extractLineRefs: extractLineRefs,
      hasLabel: hasLabel,
      extractLineMath: extractLineMath,
      extractInlineExec: extractInlineExec
    }
  };
});
