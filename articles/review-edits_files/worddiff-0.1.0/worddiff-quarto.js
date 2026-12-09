/*
 * worddiff Quarto / Markdown / LaTeX helpers:
 *   - proseWordCount(lines, lang)
 *   - extractSections(res, lang, risk)
 *   - renderMathHtml(tex)
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * Plain ES5 UMD module; zero external dependencies.
 * Works in browsers (root.WorddiffQuarto) and in Node (module.exports).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorddiffQuarto = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROSE_LANGS = { quarto: 1, markdown: 1, latex: 1, text: 1 };
  var OUTLINE_LANGS = { quarto: 1, markdown: 1, latex: 1 };
  var WORD_RE = /(?:[0-9]+(?:[.,][0-9]+)*|[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019-][A-Za-z0-9\u00C0-\u024F]+)*)/g;
  var MATH_ENV_OPEN_RE = /\\begin\{(equation|align|alignat|gather|multline|eqnarray|flalign|displaymath|math)(\*?)\}/;
  var LATEX_SKIP_ENV_RE = /\\begin\{(verbatim|lstlisting|minted|equation|align|alignat|gather|multline|eqnarray|flalign|displaymath|math)(\*?)\}/;
  var LATEX_MACRO_RE = /\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)\*?(?![A-Za-z])/g;

  function normLang(lang) {
    return lang ? String(lang).toLowerCase() : '';
  }

  function stripBom(line) {
    return line && line.charCodeAt(0) === 0xFEFF ? line.slice(1) : line;
  }

  function isEscaped(str, idx) {
    var bs = 0;
    for (var i = idx - 1; i >= 0 && str.charAt(i) === '\\'; i--) bs++;
    return (bs % 2) === 1;
  }

  function findUnescaped(str, needle, from) {
    var idx = str.indexOf(needle, from || 0);
    while (idx >= 0 && isEscaped(str, idx)) {
      idx = str.indexOf(needle, idx + needle.length);
    }
    return idx;
  }

  function countWordTokens(s) {
    if (!s) return 0;
    var m = s.match(WORD_RE);
    return m ? m.length : 0;
  }

  function stripLatexComment(line) {
    var i, ch;
    for (i = 0; i < line.length; i++) {
      ch = line.charAt(i);
      if (ch === '\\') { i++; continue; }
      if (ch === '%') return line.slice(0, i);
    }
    return line;
  }

  function isFenceOpen(line) {
    var m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) return null;
    var ch = m[1].charAt(0);
    if (ch === '`' && m[2].indexOf('`') >= 0) return null;
    return { ch: ch, len: m[1].length };
  }

  function isFenceClose(line, fence) {
    var i = 0, n = line.length, count = 0;
    while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t')) i++;
    while (i < n && line.charAt(i) === fence.ch) { count++; i++; }
    if (count < fence.len) return false;
    while (i < n && (line.charAt(i) === ' ' || line.charAt(i) === '\t' || line.charAt(i) === '\r')) i++;
    return i === n;
  }

  /* Strip HTML comments from a single line, updating multi-line state object. */
  function stripHtmlCommentsLine(line, state) {
    var s = line, idx, closeIdx;
    if (state.inComment) {
      idx = s.indexOf('-->');
      if (idx < 0) return '';
      s = s.slice(idx + 3);
      state.inComment = false;
    }
    while (true) {
      idx = s.indexOf('<!--');
      if (idx < 0) break;
      closeIdx = s.indexOf('-->', idx + 4);
      if (closeIdx >= 0) {
        s = s.slice(0, idx) + ' ' + s.slice(closeIdx + 3);
      } else {
        s = s.slice(0, idx);
        state.inComment = true;
        break;
      }
    }
    return s;
  }

  /* Strip HTML comments and inline code spans from a Markdown/Quarto line,
     updating multi-line HTML comment state. */
  function stripCommentsAndInlineCode(line, state) {
    if (!state.inComment && line.indexOf('<!--') < 0 && line.indexOf('`') < 0) return line;
    var out = '', i = 0, n = line.length, chunk = 0;
    while (i < n) {
      if (state.inComment) {
        var endIdx = line.indexOf('-->', i);
        if (endIdx < 0) return out;
        state.inComment = false;
        i = endIdx + 3;
        chunk = i;
        continue;
      }
      if (line.charAt(i) === '<' && line.slice(i, i + 4) === '<!--') {
        if (i > chunk) out += line.slice(chunk, i);
        var closeIdx = line.indexOf('-->', i + 4);
        if (closeIdx >= 0) {
          out += ' ';
          i = closeIdx + 3;
          chunk = i;
        } else {
          state.inComment = true;
          return out;
        }
        continue;
      }
      if (line.charAt(i) === '`') {
        if (i > chunk) out += line.slice(chunk, i);
        var tickEnd = i;
        while (tickEnd < n && line.charAt(tickEnd) === '`') tickEnd++;
        var tickLen = tickEnd - i;
        var closePos = -1, j = tickEnd;
        while (j < n) {
          if (line.charAt(j) === '`') {
            var ce = j;
            while (ce < n && line.charAt(ce) === '`') ce++;
            if (ce - j === tickLen) { closePos = ce; break; }
            j = ce;
          } else {
            j++;
          }
        }
        if (closePos >= 0) {
          out += ' ';
          i = closePos;
        } else {
          out += line.slice(i, tickEnd);
          i = tickEnd;
        }
        chunk = i;
        continue;
      }
      i++;
    }
    if (chunk < n) out += line.slice(chunk);
    return out;
  }

  /* Strip \newcommand, \renewcommand, \providecommand, \DeclareMathOperator
     definitions including balanced [opt] and nested {arg} groups. */
  function stripLatexMacros(s) {
    if (s.indexOf('\\') < 0) return s;
    LATEX_MACRO_RE.lastIndex = 0;
    var m = LATEX_MACRO_RE.exec(s);
    if (!m) return s;
    var out = '', last = 0, n = s.length;
    while (m !== null) {
      out += s.slice(last, m.index) + ' ';
      var p = LATEX_MACRO_RE.lastIndex;
      while (p < n && /\s/.test(s.charAt(p))) p++;
      // Macro name: { \foo } or bare \foo
      if (p < n && s.charAt(p) === '{') {
        var nameArg = readBalancedBraces(s, p);
        if (nameArg) p = nameArg.end;
      } else if (p < n && s.charAt(p) === '\\') {
        p++;
        while (p < n && /[A-Za-z]/.test(s.charAt(p))) p++;
      }
      // Optional [n][default] arguments
      for (var opt = 0; opt < 2; opt++) {
        while (p < n && /\s/.test(s.charAt(p))) p++;
        if (p < n && s.charAt(p) === '[') {
          var nextP = skipBalancedBrackets(s, p);
          if (nextP > p) p = nextP; else break;
        } else {
          break;
        }
      }
      // Definition body { ... }
      while (p < n && /\s/.test(s.charAt(p))) p++;
      if (p < n && s.charAt(p) === '{') {
        var bodyArg = readBalancedBraces(s, p);
        if (bodyArg) p = bodyArg.end;
      }
      last = p;
      LATEX_MACRO_RE.lastIndex = p;
      m = LATEX_MACRO_RE.exec(s);
    }
    out += s.slice(last);
    return out;
  }

  /* Strip single-line and multi-line display math ($$, \[, \begin{env}) from one line,
     updating `state.close` (null, '$$', '\\]', or '\\end{env}'). */
  function stripDisplayMathLine(line, state, envRe) {
    var s = line, idx, closeIdx, m;
    if (state.close) {
      closeIdx = state.close === '$$' || state.close === '\\]'
        ? findUnescaped(s, state.close, 0)
        : s.indexOf(state.close);
      if (closeIdx < 0) return '';
      s = s.slice(closeIdx + state.close.length);
      state.close = null;
    }
    if (s.indexOf('$$') < 0 && s.indexOf('\\[') < 0 && s.indexOf('\\begin{') < 0) return s;

    // Loop to strip any display math blocks on this line
    while (true) {
      var bestPos = -1, bestKind = null, bestOpenLen = 0, bestClose = '';
      idx = findUnescaped(s, '$$', 0);
      if (idx >= 0) { bestPos = idx; bestKind = '$$'; bestOpenLen = 2; bestClose = '$$'; }
      idx = findUnescaped(s, '\\[', 0);
      if (idx >= 0 && (bestPos < 0 || idx < bestPos)) { bestPos = idx; bestKind = '\\['; bestOpenLen = 2; bestClose = '\\]'; }
      m = envRe ? envRe.exec(s) : null;
      if (m && (bestPos < 0 || m.index < bestPos)) {
        bestPos = m.index; bestKind = 'env'; bestOpenLen = m[0].length;
        bestClose = '\\end{' + m[1] + m[2] + '}';
      }
      if (bestPos < 0) break;

      var afterStart = bestPos + bestOpenLen;
      closeIdx = bestKind === 'env'
        ? s.indexOf(bestClose, afterStart)
        : findUnescaped(s, bestClose, afterStart);
      if (closeIdx >= 0) {
        s = s.slice(0, bestPos) + ' ' + s.slice(closeIdx + bestClose.length);
      } else {
        s = s.slice(0, bestPos);
        state.close = bestClose;
        break;
      }
    }
    return s;
  }

  /* Strip Markdown link targets [text](url), ![alt](url), and reference links [text][ref]. */
  function stripMarkdownLinks(s) {
    s = s.replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+(?:"[^"]*"|'[^']*'))?\)/g, ' $1 ');
    s = s.replace(/!?\[([^\]]+)\]\s*\[[^\]^][^\]]*\]/g, ' $1 ');
    return s;
  }

  /* Clean one Quarto / Markdown prose line (already comment/code/math-stripped) before word counting. */
  function cleanMarkdownProseLine(s) {
    // Strip leading footnote definition marker [^id]: (keeping footnote prose)
    s = s.replace(/^\s*\[\^[^\]]+\]:\s*/, ' ');
    // Strip inline footnote markers [^id]
    s = s.replace(/\[\^[^\]]+\]/g, ' ');
    // Strip Quarto shortcodes {{< ... >}}
    s = s.replace(/\{\{<[^>]*>\}\}/g, ' ');
    // Strip LaTeX macro definitions (\newcommand, \DeclareMathOperator, etc.)
    s = stripLatexMacros(s);
    // Strip URLs in Markdown links while keeping link text
    s = stripMarkdownLinks(s);
    // Strip Pandoc/Quarto attribute blocks like {#sec-intro .unnumbered}
    s = s.replace(/\{\s*[#.][^{}]*\}/g, ' ');
    // Strip HTML tags (including autolinks like <https://...>)
    s = s.replace(/<\/?[A-Za-z][^>]*>/g, ' ');
    return s;
  }

  /* Clean one LaTeX prose line before word counting. */
  function cleanLatexProseLine(s) {
    // Strip \newcommand / \renewcommand / \providecommand / \DeclareMathOperator (handles nested braces)
    s = stripLatexMacros(s);
    // Strip \begin{env}[opt] and \end{env}
    s = s.replace(/\\(?:begin|end)\*?\{[^}]*\}(?:\[[^\]]*\])?/g, ' ');
    // Strip non-prose commands and their arguments (citations, labels, refs, preamble/includes)
    s = s.replace(/\\(?:documentclass|usepackage|bibliography|bibliographystyle|input|include|includegraphics|url|path|label|ref|eqref|autoref|cref|Cref|pageref|vref|cite[a-zA-Z]*|parencite|textcite|autocite|footcite|nocite)\*?(?:\[[^\]]*\])*\{[^}]*\}/g, ' ');
    // For \href{url}{text}, drop \href{url} and keep {text}
    s = s.replace(/\\href\{[^}]*\}/g, ' ');
    // Strip sectioning/caption command names and optional short-title [bracket]
    s = s.replace(/\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph|caption)\*?(?:\[[^\]]*\])?/g, ' ');
    // Strip remaining LaTeX command names (keeping brace arguments as prose)
    s = s.replace(/\\[A-Za-z]+\*?/g, ' ');
    // Strip escaped single characters (\%, \$, \&, \\, etc.)
    s = s.replace(/\\[^A-Za-z]/g, ' ');
    return s;
  }

  /* ------------------------------------------------------------------ */
  /* 1. proseWordCount(lines, lang)                                      */
  /* ------------------------------------------------------------------ */

  function proseWordCount(lines, lang) {
    var l = normLang(lang);
    if (!PROSE_LANGS[l]) return null;
    if (!lines || !lines.length) return 0;

    var count = 0, i, line;

    if (l === 'text') {
      for (i = 0; i < lines.length; i++) {
        count += countWordTokens(lines[i]);
      }
      return count;
    }

    if (l === 'quarto' || l === 'markdown') {
      var inYaml = false, fence = null, commentState = { inComment: false }, mathState = { close: null };
      for (i = 0; i < lines.length; i++) {
        line = lines[i] || '';
        if (i === 0) line = stripBom(line);
        if (i === 0 && /^---\s*$/.test(line)) {
          inYaml = true;
          continue;
        }
        if (inYaml) {
          if (/^(---|\.\.\.)\s*$/.test(line)) inYaml = false;
          continue;
        }
        if (fence) {
          if (isFenceClose(line, fence)) fence = null;
          continue;
        }
        if (!commentState.inComment && !mathState.close) {
          var openFence = isFenceOpen(line);
          if (openFence) {
            fence = openFence;
            continue;
          }
        }
        var cleaned = stripCommentsAndInlineCode(line, commentState);
        if (!cleaned) continue;
        cleaned = stripDisplayMathLine(cleaned, mathState, MATH_ENV_OPEN_RE);
        if (!cleaned) continue;
        // Skip Quarto div fences (::: / :::: ...)
        if (/^\s*:{3,}/.test(cleaned)) continue;
        // Skip standalone attribute blocks ({#id .class})
        if (/^\s*\{[^{}]*\}\s*$/.test(cleaned)) continue;
        // Skip Markdown link reference definitions ([ref]: https://...) but not footnote defs ([^id]: ...)
        if (/^\s*\[[^\]^][^\]]*\]:\s+\S/.test(cleaned)) continue;
        count += countWordTokens(cleanMarkdownProseLine(cleaned));
      }
      return count;
    }

    if (l === 'latex') {
      var skipState = { close: null };
      for (i = 0; i < lines.length; i++) {
        line = lines[i] || '';
        if (i === 0) line = stripBom(line);
        var noComment = stripLatexComment(line);
        var stripped = stripDisplayMathLine(noComment, skipState, LATEX_SKIP_ENV_RE);
        if (!stripped) continue;
        count += countWordTokens(cleanLatexProseLine(stripped));
      }
      return count;
    }

    return null;
  }

  /* ------------------------------------------------------------------ */
  /* 2. extractSections(res, lang, risk)                                 */
  /* ------------------------------------------------------------------ */

  /* Clean trailing ATX closing hashes and Pandoc/Quarto {#id .class} blocks. */
  function cleanMarkdownHeadingTitle(raw) {
    var t = raw.trim();
    t = t.replace(/\s*\{[^{}]*\}\s*$/, '').trim();
    t = t.replace(/\s+#+\s*$/, '').trim();
    t = t.replace(/\s*\{[^{}]*\}\s*$/, '').trim();
    return t || raw.trim();
  }

  /* Read balanced { ... } content starting at index `pos` (where str[pos] === '{'). */
  function readBalancedBraces(str, pos) {
    if (pos >= str.length || str.charAt(pos) !== '{') return null;
    var depth = 0, i = pos, n = str.length;
    while (i < n) {
      var ch = str.charAt(i);
      if (ch === '\\') { i += 2; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return { text: str.slice(pos + 1, i), end: i + 1 };
      }
      i++;
    }
    return null;
  }

  /* Read balanced [ ... ] starting at `pos` (where str[pos] === '['). */
  function skipBalancedBrackets(str, pos) {
    if (pos >= str.length || str.charAt(pos) !== '[') return pos;
    var depth = 0, i = pos, n = str.length;
    while (i < n) {
      var ch = str.charAt(i);
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) return i + 1;
      }
      i++;
    }
    return pos;
  }

  function scanHeadings(lines, lang) {
    var headings = [], i, line, m;

    if (lang === 'quarto' || lang === 'markdown') {
      var inYaml = false, fence = null, commentState = { inComment: false }, mathState = { close: null };
      for (i = 0; i < lines.length; i++) {
        line = lines[i] || '';
        if (i === 0) line = stripBom(line);
        if (i === 0 && /^---\s*$/.test(line)) { inYaml = true; continue; }
        if (inYaml) {
          if (/^(---|\.\.\.)\s*$/.test(line)) inYaml = false;
          continue;
        }
        if (fence) {
          if (isFenceClose(line, fence)) fence = null;
          continue;
        }
        if (!commentState.inComment && !mathState.close) {
          var openFence = isFenceOpen(line);
          if (openFence) { fence = openFence; continue; }
        }
        var cleaned = stripHtmlCommentsLine(line, commentState);
        if (!cleaned) continue;
        cleaned = stripDisplayMathLine(cleaned, mathState, MATH_ENV_OPEN_RE);
        if (!cleaned) continue;
        m = /^ {0,3}(#{1,6})\s+(.+?)\s*$/.exec(cleaned);
        if (m) {
          headings.push({
            level: m[1].length,
            title: cleanMarkdownHeadingTitle(m[2]),
            lineIdx: i,
            line: i + 1
          });
        }
      }
      return headings;
    }

    if (lang === 'latex') {
      var inVerb = null, cmdRe = /\\(section|subsection|subsubsection)\*?(?![A-Za-z])/g;
      var LEVELS = { section: 1, subsection: 2, subsubsection: 3 };
      for (i = 0; i < lines.length; i++) {
        line = lines[i] || '';
        if (inVerb) {
          var endTag = '\\end{' + inVerb + '}';
          var endIdx = line.indexOf(endTag);
          if (endIdx < 0) continue;
          line = line.slice(endIdx + endTag.length);
          inVerb = null;
        }
        var noComment = stripLatexComment(line);
        var vm = /\\begin\{(verbatim\*?|lstlisting\*?|minted\*?)\}/.exec(noComment);
        if (vm) {
          var envName = vm[1];
          var eTag = '\\end{' + envName + '}';
          var eIdx = noComment.indexOf(eTag, vm.index + vm[0].length);
          if (eIdx >= 0) {
            noComment = noComment.slice(0, vm.index) + ' ' + noComment.slice(eIdx + eTag.length);
          } else {
            noComment = noComment.slice(0, vm.index);
            inVerb = envName;
          }
        }
        cmdRe.lastIndex = 0;
        while ((m = cmdRe.exec(noComment)) !== null) {
          var p = cmdRe.lastIndex;
          while (p < noComment.length && /\s/.test(noComment.charAt(p))) p++;
          if (noComment.charAt(p) === '[') {
            p = skipBalancedBrackets(noComment, p);
            while (p < noComment.length && /\s/.test(noComment.charAt(p))) p++;
          }
          var arg = readBalancedBraces(noComment, p);
          if (arg) {
            headings.push({
              level: LEVELS[m[1]],
              title: arg.text.trim(),
              lineIdx: i,
              line: i + 1
            });
            cmdRe.lastIndex = arg.end;
          }
        }
      }
      return headings;
    }

    return headings;
  }

  function extractSections(res, lang, risk) {
    var empty = { sections: [], hasOutline: false };
    var l = normLang(lang);
    if (!res || !res.lines || !OUTLINE_LANGS[l]) return empty;

    var useBase = !!(res.absent && res.absent[1]) || res.lines.length < 2;
    var sideIdx = useBase ? 0 : 1;
    var lines = res.lines[sideIdx] || [];
    var rows = res.rows || [];
    var blocks = res.blocks || [];

    var headings = scanHeadings(lines, l);
    if (!headings.length) return empty;

    // Build rowOfLine + O(1) nextMapped fallback table for the scanned side
    var rowOfLine = new Int32Array(lines.length);
    var i, r;
    for (i = 0; i < lines.length; i++) rowOfLine[i] = -1;
    for (r = 0; r < rows.length; r++) {
      var cells = rows[r] && rows[r].cells;
      var cell = cells && cells[sideIdx];
      if (cell && cell.line !== null && cell.line !== undefined && cell.line >= 0 && cell.line < lines.length) {
        rowOfLine[cell.line] = r;
      }
    }
    var nextRowOfLine = new Int32Array(lines.length);
    var lastMapped = rows.length;
    for (i = lines.length - 1; i >= 0; i--) {
      if (rowOfLine[i] >= 0) lastMapped = rowOfLine[i];
      nextRowOfLine[i] = lastMapped;
    }

    function lineToRow(lineIdx) {
      if (lineIdx >= 0 && lineIdx < nextRowOfLine.length) return nextRowOfLine[lineIdx];
      return rows.length;
    }

    // Build working buckets: index 0 is provisional preamble, 1..H are real headings
    var buckets = [];
    var firstHeadingRow = lineToRow(headings[0].lineIdx);
    buckets.push({
      isPreamble: true,
      level: 1,
      title: 'Header / Preamble',
      line: 1,
      row: 0,
      rowStart: 0,
      rowEnd: firstHeadingRow,
      changes: 0,
      totalChanges: 0,
      firstSub: -1,
      firstAny: -1,
      highRisks: 0,
      risks: 0
    });

    for (i = 0; i < headings.length; i++) {
      var h = headings[i];
      var hRow = lineToRow(h.lineIdx);
      buckets.push({
        isPreamble: false,
        level: h.level,
        title: h.title,
        line: h.line,
        row: hRow,
        rowStart: hRow,
        rowEnd: rows.length,
        changes: 0,
        totalChanges: 0,
        firstSub: -1,
        firstAny: -1,
        highRisks: 0,
        risks: 0
      });
    }
    for (i = 1; i < buckets.length - 1; i++) {
      buckets[i].rowEnd = buckets[i + 1].rowStart;
    }

    function bucketForRow(targetRow) {
      // Find the last bucket whose rowStart <= targetRow (and non-empty preamble check)
      if (targetRow < buckets[1].rowStart) return buckets[0];
      var lo = 1, hi = buckets.length - 1, ans = 1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (buckets[mid].rowStart <= targetRow) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return buckets[ans];
    }

    var bucketOfBlock = Object.create(null);
    for (i = 0; i < blocks.length; i++) {
      var blk = blocks[i];
      var blkRow;
      if (!useBase) {
        if (blk.bEnd > blk.bStart && blk.bStart >= 0 && blk.bStart < rowOfLine.length && rowOfLine[blk.bStart] >= 0) {
          blkRow = rowOfLine[blk.bStart];
        } else {
          blkRow = typeof blk.row === 'number' ? blk.row : 0;
        }
      } else {
        if (blk.aEnd > blk.aStart && blk.aStart >= 0 && blk.aStart < rowOfLine.length && rowOfLine[blk.aStart] >= 0) {
          blkRow = rowOfLine[blk.aStart];
        } else {
          blkRow = typeof blk.row === 'number' ? blk.row : 0;
        }
      }
      var bkt = bucketForRow(blkRow);
      bucketOfBlock[i] = bkt;
      bkt.totalChanges++;
      if (!blk.cosmetic) {
        bkt.changes++;
        if (bkt.firstSub < 0) bkt.firstSub = i;
      }
      if (bkt.firstAny < 0) bkt.firstAny = i;
    }

    // Map risk items onto their section buckets
    var riskItems = (risk && Array.isArray(risk.items)) ? risk.items : [];
    for (i = 0; i < riskItems.length; i++) {
      var it = riskItems[i];
      if (!it) continue;
      var rb = (it.block !== undefined && bucketOfBlock[it.block]) ? bucketOfBlock[it.block] :
        (typeof it.row === 'number' ? bucketForRow(it.row) : null);
      if (!rb) continue;
      rb.risks++;
      if (it.severity === 'high') rb.highRisks++;
    }

    var sections = [];
    for (i = 0; i < buckets.length; i++) {
      var b = buckets[i];
      if (b.isPreamble && b.totalChanges === 0) continue;
      sections.push({
        level: b.level,
        title: b.title,
        line: b.line,
        row: b.row,
        changes: b.changes,
        totalChanges: b.totalChanges,
        firstBlock: b.firstSub >= 0 ? b.firstSub : b.firstAny,
        highRisks: b.highRisks,
        risks: b.risks
      });
    }

    var hasOutline = sections.length >= 2 || (sections.length === 1 && sections[0].changes > 0);
    return { sections: sections, hasOutline: hasOutline };
  }

  /* ------------------------------------------------------------------ */
  /* 3. renderMathHtml(tex)                                              */
  /* ------------------------------------------------------------------ */

  function escHtml(s) {
    return s.replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var SYMBOLS = {
    // Lowercase Greek
    alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4',
    epsilon: '\u03b5', varepsilon: '\u03b5', zeta: '\u03b6', eta: '\u03b7',
    theta: '\u03b8', vartheta: '\u03d1', iota: '\u03b9', kappa: '\u03ba',
    lambda: '\u03bb', mu: '\u03bc', nu: '\u03bd', xi: '\u03be',
    omicron: '\u03bf', pi: '\u03c0', varpi: '\u03d6', rho: '\u03c1',
    varrho: '\u03f1', sigma: '\u03c3', varsigma: '\u03c2', tau: '\u03c4',
    upsilon: '\u03c5', phi: '\u03c6', varphi: '\u03c6', chi: '\u03c7',
    psi: '\u03c8', omega: '\u03c9',
    // Uppercase Greek
    Gamma: '\u0393', Delta: '\u0394', Theta: '\u0398', Lambda: '\u039b',
    Xi: '\u039e', Pi: '\u03a0', Sigma: '\u03a3', Upsilon: '\u03a5',
    Phi: '\u03a6', Psi: '\u03a8', Omega: '\u03a9',
    // Operators and relations
    sum: '\u2211', prod: '\u220f', 'int': '\u222b',
    iint: '\u222c', iiint: '\u222d', oint: '\u222e',
    pm: '\u00b1', mp: '\u2213', times: '\u00d7', cdot: '\u22c5', div: '\u00f7',
    le: '\u2264', leq: '\u2264', ge: '\u2265', geq: '\u2265',
    ne: '\u2260', neq: '\u2260', approx: '\u2248', sim: '\u223c',
    equiv: '\u2261', propto: '\u221d',
    'in': '\u2208', notin: '\u2209',
    subset: '\u2282', subseteq: '\u2286', supset: '\u2283', supseteq: '\u2287',
    cup: '\u222a', cap: '\u2229',
    to: '\u2192', rightarrow: '\u2192', leftarrow: '\u2190',
    leftrightarrow: '\u2194', Rightarrow: '\u21d2', Leftarrow: '\u21d0',
    Leftrightarrow: '\u21d4', iff: '\u21d4', mapsto: '\u21a6',
    infty: '\u221e', partial: '\u2202', nabla: '\u2207',
    ldots: '\u2026', dots: '\u2026', cdots: '\u22ef',
    forall: '\u2200', exists: '\u2203', emptyset: '\u2205', varnothing: '\u2205',
    neg: '\u00ac', lnot: '\u00ac', wedge: '\u2227', land: '\u2227',
    vee: '\u2228', lor: '\u2228', perp: '\u22a5', parallel: '\u2225',
    circ: '\u2218', oplus: '\u2295', otimes: '\u2297',
    ell: '\u2113', hbar: '\u210f', prime: '\u2032',
    langle: '\u27e8', rangle: '\u27e9',
    lfloor: '\u230a', rfloor: '\u230b', lceil: '\u2308', rceil: '\u2309',
    mid: '|', setminus: '\\'
  };

  var ACCENTS = {
    hat: '\u0302', widehat: '\u0302',
    bar: '\u0304', overline: '\u0304',
    tilde: '\u0303', widetilde: '\u0303',
    vec: '\u20d7',
    dot: '\u0307', ddot: '\u0308'
  };

  var NAMED_OPS = {
    sin: 1, cos: 1, tan: 1, sec: 1, csc: 1, cot: 1,
    arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1,
    log: 1, ln: 1, exp: 1, lim: 1, max: 1, min: 1, sup: 1, inf: 1,
    arg: 1, det: 1, dim: 1, gcd: 1, Pr: 1, deg: 1, ker: 1
  };

  var NOOP_CMDS = {
    displaystyle: 1, textstyle: 1, scriptstyle: 1, scriptscriptstyle: 1,
    limits: 1, nolimits: 1, big: 1, Big: 1, bigg: 1, Bigg: 1,
    bigl: 1, bigr: 1, Bigl: 1, Bigr: 1, biggl: 1, biggr: 1, Biggl: 1, Biggr: 1
  };

  var UNWRAP_CMDS = {
    mathbb: 1, mathcal: 1, mathit: 1, mathsf: 1, mathtt: 1, mathfrak: 1
  };

  var ESC_CHARS = {
    '{': '{', '}': '}', '%': '%', '$': '$', '&': '&amp;', '_': '_', '#': '#',
    ',': ' ', ';': ' ', ':': ' ', ' ': ' ', '!': ''
  };

  var ALIGN_ENVS = {
    align: 1, aligned: 1, alignat: 1, eqnarray: 1, flalign: 1, split: 1
  };

  var DISPLAY_ENVS = {
    equation: 1, gather: 1, multline: 1,
    align: 1, aligned: 1, alignat: 1, eqnarray: 1, flalign: 1, split: 1
  };

  var MATRIX_DELIMS = {
    matrix: ['', ''],
    pmatrix: ['(', ')'],
    bmatrix: ['[', ']'],
    Bmatrix: ['{', '}'],
    vmatrix: ['|', '|'],
    Vmatrix: ['\u2016', '\u2016']
  };

  function stripMathDelimiters(raw) {
    var s = raw.trim();
    var inAlign = false;
    var m = /^\\begin\{(equation|align|aligned|alignat|gather|multline|eqnarray|flalign|split)(\*?)\}([\s\S]*?)\\end\{\1\2\}$/.exec(s);
    if (m) {
      var envBase = m[1];
      inAlign = !!ALIGN_ENVS[envBase];
      var inner = m[3].trim();
      if (envBase === 'alignat' && inner.charAt(0) === '{') {
        var colArg = readBalancedBraces(inner, 0);
        if (colArg) inner = inner.slice(colArg.end).trim();
      }
      return { tex: inner, inAlign: inAlign };
    }
    if (s.length >= 4 && s.slice(0, 2) === '$$' && s.slice(-2) === '$$') {
      return { tex: s.slice(2, -2).trim(), inAlign: false };
    }
    if (s.length >= 4 && s.slice(0, 2) === '\\[' && s.slice(-2) === '\\]') {
      return { tex: s.slice(2, -2).trim(), inAlign: false };
    }
    if (s.length >= 4 && s.slice(0, 2) === '\\(' && s.slice(-2) === '\\)') {
      return { tex: s.slice(2, -2).trim(), inAlign: false };
    }
    if (s.length >= 2 && s.charAt(0) === '$' && s.charAt(s.length - 1) === '$') {
      return { tex: s.slice(1, -1).trim(), inAlign: false };
    }
    return { tex: s, inAlign: false };
  }

  /* Insert combining mark before any trailing closing HTML tags (linear, ReDoS-safe). */
  function applyAccent(html, mark) {
    if (!html) return mark;
    var end = html.length;
    while (end > 3 && html.charAt(end - 1) === '>') {
      var open = html.lastIndexOf('</', end - 2);
      if (open < 0) break;
      var ok = open + 2 < end - 1;
      for (var k = open + 2; k < end - 1; k++) {
        var cc = html.charCodeAt(k);
        if (!((cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122))) { ok = false; break; }
      }
      if (!ok) break;
      end = open;
    }
    if (end < html.length) {
      return html.slice(0, end) + mark + html.slice(end);
    }
    return html + mark;
  }

  function renderMathHtml(tex) {
    if (tex === null || tex === undefined) return '';
    var stripped = stripMathDelimiters(String(tex));
    var src = stripped.tex;
    if (!src) return '';
    var truncated = false;
    if (src.length > 20000) {
      src = src.slice(0, 20000);
      truncated = true;
    }

    var pos = 0, len = src.length, MAX_DEPTH = 32;
    var alignDepth = stripped.inAlign ? 1 : 0;

    function skipWs() {
      while (pos < len && /\s/.test(src.charAt(pos))) pos++;
    }

    function readRawTextArg() {
      skipWs();
      if (pos >= len) return '';
      if (src.charAt(pos) !== '{') {
        return escHtml(src.charAt(pos++));
      }
      pos++; // consume '{'
      var depth = 1, out = '';
      while (pos < len && depth > 0) {
        var ch = src.charAt(pos++);
        if (ch === '\\' && pos < len) {
          var nx = src.charAt(pos++);
          if (Object.prototype.hasOwnProperty.call(ESC_CHARS, nx)) {
            out += ESC_CHARS[nx];
          } else {
            out += escHtml('\\' + nx);
          }
          continue;
        }
        if (ch === '{') { depth++; out += '{'; continue; }
        if (ch === '}') {
          depth--;
          if (depth > 0) out += '}';
          continue;
        }
        out += escHtml(ch);
      }
      return out;
    }

    function readArg(depth) {
      skipWs();
      if (pos >= len) return '';
      if (depth >= MAX_DEPTH) return escHtml(src.charAt(pos++));
      var ch = src.charAt(pos);
      if (ch === '{') {
        pos++;
        var inner = parseSeq('}', depth + 1);
        if (pos < len && src.charAt(pos) === '}') pos++;
        return inner;
      }
      if (ch === '\\') {
        return parseCommand(depth + 1);
      }
      pos++;
      return escHtml(ch);
    }

    function parseCommand(depth) {
      pos++; // consume '\'
      if (pos >= len) return '';
      var ch = src.charAt(pos);

      // Single non-letter escaped command: \, \; \! \{ \} \\ etc.
      if (!/[A-Za-z]/.test(ch)) {
        pos++;
        if (ch === '\\') {
          // Optional '*' and optional vertical spacing like \\[6pt]
          if (pos < len && src.charAt(pos) === '*') pos++;
          var save = pos;
          skipWs();
          if (pos < len && src.charAt(pos) === '[') {
            var spEnd = skipBalancedBrackets(src, pos);
            if (spEnd > pos && spEnd - pos <= 24) pos = spEnd;
            else pos = save;
          } else {
            pos = save;
          }
          return '<br>';
        }
        if (Object.prototype.hasOwnProperty.call(ESC_CHARS, ch)) return ESC_CHARS[ch];
        return escHtml(ch);
      }

      var start = pos;
      while (pos < len && /[A-Za-z]/.test(src.charAt(pos))) pos++;
      var cmd = src.slice(start, pos);

      // Handle nested \begin{...} and \end{...} (e.g. \begin{aligned} inside $$...$$)
      if (cmd === 'begin' || cmd === 'end') {
        var envRaw = readRawTextArg().trim();
        var envBase = envRaw.replace(/\*$/, '');
        if (cmd === 'begin') {
          if (DISPLAY_ENVS[envBase]) {
            if (ALIGN_ENVS[envBase]) alignDepth++;
            var s0 = pos;
            skipWs();
            if (pos < len && src.charAt(pos) === '[') {
              var bEnd = skipBalancedBrackets(src, pos);
              if (bEnd > pos && bEnd - pos <= 16) pos = bEnd; else pos = s0;
            } else {
              pos = s0;
            }
            if (envBase === 'alignat') {
              skipWs();
              if (pos < len && src.charAt(pos) === '{') readRawTextArg();
            }
            return '';
          }
          if (envBase === 'cases') { alignDepth++; return '{ '; }
          if (Object.prototype.hasOwnProperty.call(MATRIX_DELIMS, envBase)) {
            alignDepth++;
            return MATRIX_DELIMS[envBase][0];
          }
          return '';
        } else {
          if (DISPLAY_ENVS[envBase]) {
            if (ALIGN_ENVS[envBase] && alignDepth > 0) alignDepth--;
            return '';
          }
          if (envBase === 'cases') { if (alignDepth > 0) alignDepth--; return ''; }
          if (Object.prototype.hasOwnProperty.call(MATRIX_DELIMS, envBase)) {
            if (alignDepth > 0) alignDepth--;
            return MATRIX_DELIMS[envBase][1];
          }
          return '';
        }
      }

      // Skip optional invisible delimiter after \left / \right
      if (cmd === 'left' || cmd === 'right') {
        skipWs();
        if (pos < len && src.charAt(pos) === '.') pos++;
        return '';
      }

      if (cmd === 'quad' || cmd === 'qquad') return ' ';
      if (NOOP_CMDS[cmd]) return '';

      if (cmd === 'label' || cmd === 'tag') {
        readRawTextArg();
        return '';
      }

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
        var num = readArg(depth + 1);
        var den = readArg(depth + 1);
        return '<span class="wd-mfrac"><span class="wd-mnum">' + num +
          '</span><span class="wd-mden">' + den + '</span></span>';
      }

      if (cmd === 'sqrt') {
        skipWs();
        var rootIdx = '';
        if (pos < len && src.charAt(pos) === '[') {
          if (depth < MAX_DEPTH) {
            pos++;
            var idxHtml = parseSeq(']', depth + 1);
            if (pos < len && src.charAt(pos) === ']') pos++;
            rootIdx = '<sup>' + idxHtml + '</sup>';
          } else {
            pos++;
          }
        }
        var rad = readArg(depth + 1);
        return '<span class="wd-msqrt">' + rootIdx + '\u221a<span class="wd-mrad">' + rad + '</span></span>';
      }

      if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox') {
        return '<span class="wd-mtext">' + readRawTextArg() + '</span>';
      }

      if (cmd === 'mathrm' || cmd === 'operatorname') {
        if (cmd === 'operatorname' && pos < len && src.charAt(pos) === '*') pos++;
        return '<span class="wd-mtext">' + readArg(depth + 1) + '</span>';
      }

      if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm' || cmd === 'textbf') {
        return '<b>' + readArg(depth + 1) + '</b>';
      }

      if (cmd === 'textit' || cmd === 'emph') {
        return '<i>' + readArg(depth + 1) + '</i>';
      }

      if (UNWRAP_CMDS[cmd]) {
        return readArg(depth + 1);
      }

      if (Object.prototype.hasOwnProperty.call(ACCENTS, cmd)) {
        return applyAccent(readArg(depth + 1), ACCENTS[cmd]);
      }

      if (Object.prototype.hasOwnProperty.call(SYMBOLS, cmd)) {
        return SYMBOLS[cmd];
      }

      if (NAMED_OPS[cmd]) {
        return '<span class="wd-mtext">' + cmd + '</span>';
      }

      return escHtml('\\' + cmd);
    }

    function parseSeq(stopChar, depth) {
      var out = '';
      while (pos < len) {
        var ch = src.charAt(pos);
        if (stopChar && ch === stopChar) break;
        if (ch === '}') { pos++; continue; }
        if (ch === '{') {
          if (depth >= MAX_DEPTH) { pos++; continue; }
          pos++;
          out += parseSeq('}', depth + 1);
          if (pos < len && src.charAt(pos) === '}') pos++;
          continue;
        }
        if (ch === '&') {
          pos++;
          out += alignDepth > 0 ? ' ' : '&amp;';
          continue;
        }
        if (ch === '^') {
          pos++;
          out += '<sup>' + readArg(depth + 1) + '</sup>';
          continue;
        }
        if (ch === '_') {
          pos++;
          out += '<sub>' + readArg(depth + 1) + '</sub>';
          continue;
        }
        if (ch === '\\') {
          if (depth >= MAX_DEPTH) { pos++; out += '\\'; continue; }
          out += parseCommand(depth);
          continue;
        }
        pos++;
        out += escHtml(ch);
      }
      return out;
    }

    var rendered = parseSeq(null, 0).replace(/[ \t]{2,}/g, ' ').replace(/\s*<br>\s*/g, '<br>').trim();
    return truncated ? rendered + '\u2026' : rendered;
  }

  return {
    proseWordCount: proseWordCount,
    extractSections: extractSections,
    renderMathHtml: renderMathHtml
  };
});
