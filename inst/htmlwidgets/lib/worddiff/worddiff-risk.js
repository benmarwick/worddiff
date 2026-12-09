/*
 * worddiff risk flags: citation verification against .bib keys, cross-reference
 * checks, and executable code-chunk edits.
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

  /* Scan all lines of a document to classify prose vs chunks and collect
     all defined labels and cross-references. */
  function scanDoc(lines, lang) {
    var kinds = new Array(lines.length);
    var chunks = new Array(lines.length);
    var labels = Object.create(null);
    var lineLabels = [];
    var allXrefs = Object.create(null);
    var i, line, m;

    for (i = 0; i < lines.length; i++) lineLabels.push([]);

    if (lang === 'quarto' || lang === 'markdown') {
      var inYaml = false, fence = null, curChunk = null;
      for (i = 0; i < lines.length; i++) {
        line = lines[i];
        if (i === 0 && /^---\s*$/.test(line)) {
          inYaml = true; kinds[i] = 'yaml'; continue;
        }
        if (inYaml) {
          kinds[i] = 'yaml';
          if (/^(---|\.\.\.)\s*$/.test(line)) inYaml = false;
          continue;
        }
        if (fence) {
          var closeRe = new RegExp('^\\s*' + fence.ch + '{' + fence.len + ',}\\s*$');
          if (closeRe.test(line)) {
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
        m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
        if (m) {
          fence = { ch: m[1].charAt(0), len: m[1].length };
          curChunk = parseChunkHeader(m[2] || '');
          kinds[i] = curChunk ? 'chunk-open' : 'fence';
          chunks[i] = curChunk;
          if (curChunk && curChunk.label) {
            labels[curChunk.label] = true;
            lineLabels[i].push(curChunk.label);
          }
          continue;
        }
        kinds[i] = 'prose';
        // Collect Pandoc/Quarto {#id} labels and LaTeX \label{...}
        var cleanLine = stripInlineCode(line);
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
      }
      return { kinds: kinds, chunks: chunks, labels: labels, lineLabels: lineLabels, allXrefs: allXrefs };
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
        var cl = stripLatexComment(line);
        var lRe = /\\label\{([^}]+)\}/g;
        while ((m = lRe.exec(cl)) !== null) {
          var k = m[1].trim();
          if (k) { labels[k] = true; lineLabels[i].push(k); }
        }
        var r2 = extractLineRefs(cl, lang);
        r2.xrefs.forEach(function (xk) { allXrefs[xk] = true; });
      }
      return { kinds: kinds, chunks: chunks, labels: labels, lineLabels: lineLabels, allXrefs: allXrefs };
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

  function fmtList(keys, prefix) {
    var shown = keys.slice(0, 3).map(function (k) { return (prefix || '') + k; });
    if (keys.length > 3) shown.push('+' + (keys.length - 3) + ' more');
    return shown.join(', ');
  }

  function collectRange(lines, doc, from, to, lang) {
    var cites = [], xrefs = [], lbls = [];
    for (var i = from; i < to; i++) {
      if (doc.kinds[i] === 'prose') {
        var r = extractLineRefs(lines[i], lang);
        cites = cites.concat(r.cites);
        xrefs = xrefs.concat(r.xrefs);
      }
      if (doc.lineLabels[i] && doc.lineLabels[i].length) {
        lbls = lbls.concat(doc.lineLabels[i]);
      }
    }
    return { cites: cites, xrefs: xrefs, labels: lbls };
  }

  function analyse(res, lang, bib) {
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

    var items = [], byBlock = Object.create(null);
    function push(bi, row, line, kind, severity, title, detail) {
      var it = { id: items.length, block: bi, row: row, line: line,
                 kind: kind, severity: severity, title: title, detail: detail };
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
    });

    var highCount = items.filter(function (it) { return it.severity === 'high'; }).length;
    return { items: items, byBlock: byBlock, bibFiles: bibFiles, highCount: highCount };
  }

  return {
    analyse: analyse,
    _internal: { scanDoc: scanDoc, extractLineRefs: extractLineRefs, hasLabel: hasLabel }
  };
});
