/*
 * worddiff highlighter: small, stateful line tokenizers for the files
 * R users write: R, Quarto, R Markdown, Markdown, YAML, BibTeX, LaTeX.
 * Copyright (c) 2026 Ben Marwick. MIT licence.
 *
 * highlightLines(lines, lang) returns, for each line, a sorted list of
 * non-overlapping [start, end, class] spans. Unclassed text is omitted.
 *
 * Classes: c comment, s string, n number, k keyword, v constant,
 * f function call, o operator, p punctuation/markup, h heading,
 * st strong, em emphasis, cd inline code, ln link text, u url,
 * ci citation/cross-reference, m math, mt meta (chunk headers, options,
 * front-matter fences, Quarto divs), ky key (YAML, BibTeX), tg tag.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorddiffHighlight = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function Spans(n) { this.n = n; this.list = []; this.claimed = new Uint8Array(n); }
  Spans.prototype.add = function (s, e, cls) {
    if (e <= s) return;
    for (var i = s; i < e; i++) if (this.claimed[i]) return;   // first come, first served
    for (i = s; i < e; i++) this.claimed[i] = 1;
    this.list.push([s, e, cls]);
  };
  Spans.prototype.free = function (s, e) {
    for (var i = s; i < e; i++) if (this.claimed[i]) return false;
    return true;
  };
  Spans.prototype.done = function () {
    return this.list.sort(function (a, b) { return a[0] - b[0]; });
  };

  function eachMatch(re, line, fn) {
    re.lastIndex = 0;
    var m;
    while ((m = re.exec(line)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      fn(m);
    }
  }

  /* ---------------- R ---------------- */

  var R_KEYWORDS = new Set(['if', 'else', 'repeat', 'while', 'function', 'for', 'in', 'next', 'break', 'return', 'switch']);
  var R_CONSTANTS = new Set(['TRUE', 'FALSE', 'NULL', 'NA', 'NA_integer_', 'NA_real_', 'NA_character_', 'NA_complex_', 'Inf', 'NaN', 'T', 'F']);
  var R_NUM = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[iL]?/;
  var R_IDENT = /^(?:[A-Za-z\u00c0-\uffff]|\.(?![0-9]))[A-Za-z0-9._\u00c0-\uffff]*/;
  var R_OP = /^(?:%[^%\s]*%|<<-|->>|<-|->|\|>|\|\||&&|==|!=|<=|>=|:::|::|\\(?=\()|[-+*\/^~!&|<>=?$@:])/;

  function stringEnd(line, i, q) {
    for (; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '\\') { i++; continue; }
      if (ch === q) return i + 1;
    }
    return -1;
  }

  function rLine(line, st, sp, from) {
    var i = from || 0, n = line.length, m;
    if (st.rstr) {
      var e0 = stringEnd(line, i, st.rstr);
      if (e0 < 0) { sp.add(i, n, 's'); return; }
      sp.add(i, e0, 's'); i = e0; st.rstr = null;
    }
    while (i < n) {
      var ch = line.charAt(i), rest = line.slice(i);
      if (ch === '#') { sp.add(i, n, 'c'); return; }
      if (ch === '"' || ch === "'") {
        var e = stringEnd(line, i + 1, ch);
        if (e < 0) { sp.add(i, n, 's'); st.rstr = ch; return; }
        sp.add(i, e, 's'); i = e; continue;
      }
      if (ch === '`') {
        var b = line.indexOf('`', i + 1);
        i = b < 0 ? n : b + 1; continue;
      }
      if ((m = R_NUM.exec(rest)) && !/[A-Za-z0-9_.]/.test(line.charAt(i - 1) || ' ')) {
        sp.add(i, i + m[0].length, 'n'); i += m[0].length; continue;
      }
      if ((m = R_IDENT.exec(rest))) {
        var w = m[0], after = line.slice(i + w.length);
        if (R_KEYWORDS.has(w)) sp.add(i, i + w.length, 'k');
        else if (R_CONSTANTS.has(w)) sp.add(i, i + w.length, 'v');
        else if (/^\s*\(/.test(after)) sp.add(i, i + w.length, 'f');
        i += w.length; continue;
      }
      if ((m = R_OP.exec(rest))) { sp.add(i, i + m[0].length, 'o'); i += m[0].length; continue; }
      i++;
    }
  }

  /* ---------------- generic code (python, bash, sql, js, ...) ---------------- */

  var GEN_KEYWORDS = new Set(('def class return if else elif for while in import from as with lambda try except finally ' +
    'raise yield pass break continue and or not is None True False function var let const new this then fi do done ' +
    'case esac echo export local select where group by order having join left right inner outer on insert into values ' +
    'update set delete create table drop limit distinct union all null true false').split(' '));

  function genericLine(line, st, sp, lang) {
    var i = 0, n = line.length, m;
    var lineComment = lang === 'sql' ? '--' : (/^(js|javascript|ts|c|cpp|java|rust|go|ojs)$/.test(lang) ? '//' : '#');
    while (i < n) {
      var rest = line.slice(i), ch = line.charAt(i);
      if (rest.indexOf(lineComment) === 0) { sp.add(i, n, 'c'); return; }
      if (ch === '"' || ch === "'") {
        var e = stringEnd(line, i + 1, ch);
        if (e < 0) e = n;
        sp.add(i, e, 's'); i = e; continue;
      }
      if ((m = /^\d+(?:\.\d+)?/.exec(rest)) && !/[A-Za-z0-9_]/.test(line.charAt(i - 1) || ' ')) {
        sp.add(i, i + m[0].length, 'n'); i += m[0].length; continue;
      }
      if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
        var w = m[0];
        if (GEN_KEYWORDS.has(lang === 'sql' ? w.toLowerCase() : w)) sp.add(i, i + w.length, 'k');
        else if (/^\s*\(/.test(line.slice(i + w.length))) sp.add(i, i + w.length, 'f');
        i += w.length; continue;
      }
      i++;
    }
  }

  /* ---------------- YAML ---------------- */

  function yamlValue(line, s, sp) {
    var v = line.slice(s), m, lead = v.length - v.replace(/^\s+/, '').length;
    var t = v.trim();
    if (!t) return;
    var vs = s + lead, ve = s + lead + t.length;
    var hash = t.search(/\s#/);
    if (hash >= 0) { sp.add(vs + hash + 1, line.length, 'c'); t = t.slice(0, hash).trim(); ve = vs + t.length; }
    if (/^(true|false|yes|no|null|~)$/i.test(t)) sp.add(vs, vs + t.length, 'v');
    else if (/^-?\d+(\.\d+)?$/.test(t)) sp.add(vs, vs + t.length, 'n');
    else if (/^["']/.test(t)) sp.add(vs, ve, 's');
    else if ((m = /^!expr\b/.exec(t))) sp.add(vs, vs + 5, 'k');
    else if (/^[|>][-+]?$/.test(t)) sp.add(vs, vs + t.length, 'o');
    else sp.add(vs, ve, 's');
  }

  function yamlLine(line, st, sp) {
    var m;
    if ((m = /^(\s*)#.*$/.exec(line))) { sp.add(m[1].length, line.length, 'c'); return; }
    if ((m = /^(\s*)(- )?/.exec(line)) && m[2]) sp.add(m[1].length, m[1].length + 1, 'p');
    var re = /^(\s*(?:- )?)([^:#\s][^:#]*?|"[^"]*"|'[^']*')(\s*:)(?=\s|$)/;
    if ((m = re.exec(line))) {
      var ks = m[1].length, ke = ks + m[2].length;
      sp.add(ks, ke, 'ky');
      sp.add(ke, ke + m[3].length, 'p');
      yamlValue(line, ke + m[3].length, sp);
    } else if ((m = /^(\s*- )(.*)$/.exec(line))) {
      yamlValue(line, m[1].length, sp);
    }
  }

  /* ---------------- BibTeX ---------------- */

  function bibLine(line, st, sp) {
    var m;
    if ((m = /^\s*%.*$/.exec(line))) { sp.add(0, line.length, 'c'); return; }
    if ((m = /^(\s*)(@[A-Za-z]+)(\s*[{(]\s*)([^,\s]*)/.exec(line))) {
      var s = m[1].length;
      sp.add(s, s + m[2].length, 'k');
      var ks = s + m[2].length + m[3].length;
      sp.add(ks, ks + m[4].length, 'ky');
      return;
    }
    if ((m = /^(\s*)([A-Za-z][A-Za-z0-9_-]*)(\s*=\s*)(.*)$/.exec(line))) {
      var fs = m[1].length, fe = fs + m[2].length;
      sp.add(fs, fe, 'ky');
      sp.add(fe, fe + m[3].length, 'o');
      var vs = fe + m[3].length, val = m[4];
      if (/^\d+,?\s*$/.test(val)) sp.add(vs, vs + val.replace(/,?\s*$/, '').length, 'n');
      else sp.add(vs, vs + val.replace(/,?\s*$/, '').length, 's');
      return;
    }
    if (st.inBib !== false && line.trim() && line.trim() !== '}') sp.add(0, line.length, 's');
  }

  /* ---------------- LaTeX ---------------- */

  function texLine(line, st, sp) {
    eachMatch(/(^|[^\\])(%.*)$/g, line, function (m) { var s = m.index + m[1].length; sp.add(s, line.length, 'c'); });
    eachMatch(/\$\$[^$]*\$\$|\$[^$\n]+\$|\\\(.+?\\\)|\\\[.+?\\\]/g, line, function (m) { sp.add(m.index, m.index + m[0].length, 'm'); });
    eachMatch(/\\(?:[A-Za-z@]+\*?|.)/g, line, function (m) { sp.add(m.index, m.index + m[0].length, 'k'); });
    eachMatch(/[{}\[\]]/g, line, function (m) { sp.add(m.index, m.index + 1, 'p'); });
  }

  /* ---------------- Markdown / Quarto / R Markdown ---------------- */

  function mdInline(line, sp, from) {
    from = from || 0;
    function each(re, fn) {
      re.lastIndex = from;
      var m;
      while ((m = re.exec(line)) !== null) { if (!m[0].length) { re.lastIndex++; continue; } fn(m); }
    }
    // HTML comments on one line
    each(/<!--.*?-->/g, function (m) { sp.add(m.index, m.index + m[0].length, 'c'); });
    // Quarto shortcodes
    each(/\{\{<[^}]*>\}\}/g, function (m) { sp.add(m.index, m.index + m[0].length, 'mt'); });
    // inline code, including inline R `r x`
    each(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, function (m) { sp.add(m.index, m.index + m[0].length, 'cd'); });
    // math
    each(/\$\$[^$]+\$\$|\$(?=\S)[^$\n]*?\S\$(?!\d)/g, function (m) { sp.add(m.index, m.index + m[0].length, 'm'); });
    // images and links
    each(/(!?\[)([^\]\n]*)(\]\()([^)\s]*)((?:\s+"[^"]*")?\))(\{[^}]*\})?/g, function (m) {
      var s = m.index;
      if (!sp.free(s, s + m[0].length)) return;
      sp.add(s, s + m[1].length, 'p'); s += m[1].length;
      sp.add(s, s + m[2].length, 'ln'); s += m[2].length;
      sp.add(s, s + m[3].length, 'p'); s += m[3].length;
      sp.add(s, s + m[4].length, 'u'); s += m[4].length;
      sp.add(s, s + m[5].length, 'p'); s += m[5].length;
      if (m[6]) sp.add(s, s + m[6].length, 'mt');
    });
    // autolinks and bare urls
    each(/<https?:\/\/[^>\s]+>|https?:\/\/[^\s)>\]]+/g, function (m) { sp.add(m.index, m.index + m[0].length, 'u'); });
    // footnotes and citations / cross-references
    each(/\[\^[^\]]+\]/g, function (m) { sp.add(m.index, m.index + m[0].length, 'ci'); });
    each(/(^|[\s\[;(-])(-?@[A-Za-z0-9_][\w:.#$%&+?<>~\/-]*[\w])/g, function (m) {
      var s = m.index + m[1].length; sp.add(s, s + m[2].length, 'ci');
    });
    // strong, then emphasis
    each(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, function (m) {
      if (m[1] === '__' && /\w/.test(line.charAt(m.index - 1) || ' ')) return;
      sp.add(m.index, m.index + m[0].length, 'st');
    });
    each(/(\*|_)(?=[^\s*_])([^*_\n]*?[^\s*_])\1/g, function (m) {
      if (m[1] === '_' && (/\w/.test(line.charAt(m.index - 1) || ' ') || /\w/.test(line.charAt(m.index + m[0].length) || ' '))) return;
      sp.add(m.index, m.index + m[0].length, 'em');
    });
    // inline attributes and spans: [text]{.class}
    each(/\]\{[^}]*\}/g, function (m) { sp.add(m.index + 1, m.index + m[0].length, 'mt'); });
    // html tags
    each(/<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>/g, function (m) { sp.add(m.index, m.index + m[0].length, 'tg'); });
  }

  function fenceLang(info) {
    var m = /^\s*\{?\s*[.=]?([A-Za-z0-9_+-]+)/.exec(info || '');
    return m ? m[1].toLowerCase() : '';
  }

  function codeLang(lang) {
    if (lang === 'r' || lang === 'rscript' || lang === 'webr' || lang === 'shinylive-r') return 'r';
    if (lang === 'yaml' || lang === 'yml') return 'yaml';
    if (lang === 'tex' || lang === 'latex') return 'latex';
    if (lang === 'bib' || lang === 'bibtex') return 'bibtex';
    if (lang === 'md' || lang === 'markdown') return 'markdown';
    return lang || 'text';
  }

  function codeLine(line, st, sp, lang) {
    if (lang === 'r') return rLine(line, st, sp);
    if (lang === 'yaml') return yamlLine(line, st, sp);
    if (lang === 'latex') return texLine(line, st, sp);
    if (lang === 'bibtex') return bibLine(line, st, sp);
    if (lang === 'markdown') return mdInline(line, sp);
    if (lang === 'text' || lang === 'output' || lang === '') return;
    return genericLine(line, st, sp, lang);
  }

  function mdLine(line, st, sp, idx) {
    var m;
    // front matter
    if (idx === 0 && /^---\s*$/.test(line)) { st.mode = 'fm'; sp.add(0, line.length, 'mt'); return; }
    if (st.mode === 'fm') {
      if (/^(---|\.\.\.)\s*$/.test(line)) { st.mode = 'md'; sp.add(0, line.length, 'mt'); return; }
      return yamlLine(line, st, sp);
    }
    if (st.mode === 'comment') {
      var ce = line.indexOf('-->');
      if (ce < 0) { sp.add(0, line.length, 'c'); return; }
      sp.add(0, ce + 3, 'c'); st.mode = 'md';
      return mdInline(line, sp, ce + 3);
    }
    if (st.mode === 'math') {
      var me = line.indexOf('$$');
      if (me < 0) { sp.add(0, line.length, 'm'); return; }
      sp.add(0, me + 2, 'm'); st.mode = 'md';
      return mdInline(line, sp, me + 2);
    }
    if (st.mode === 'code') {
      m = /^(\s*)(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[2].charAt(0) === st.fence.charAt(0) && m[2].length >= st.fence.length) {
        st.mode = 'md'; sp.add(m[1].length, line.length, 'mt'); return;
      }
      if ((m = /^(\s*)(#\||--\||\/\/\|)(.*)$/.exec(line))) {     // Quarto chunk options
        sp.add(m[1].length, m[1].length + m[2].length, 'mt');
        var sub = new Spans(line.length);
        yamlLine(line.slice(m[1].length + m[2].length), {}, sub);
        sub.done().forEach(function (t) { sp.add(t[0] + m[1].length + m[2].length, t[1] + m[1].length + m[2].length, t[2] === 's' ? 'mt' : t[2]); });
        return;
      }
      return codeLine(line, st.sub, sp, st.lang);
    }
    // markdown mode
    if ((m = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line))) {
      st.mode = 'code'; st.fence = m[2]; st.lang = codeLang(fenceLang(m[3])); st.sub = {};
      sp.add(m[1].length, m[1].length + m[2].length, 'p');
      sp.add(m[1].length + m[2].length, line.length, 'mt');
      return;
    }
    if ((m = /^\s*:{3,}.*$/.exec(line))) { sp.add(0, line.length, 'mt'); return; }
    if ((m = /^\s{0,3}#{1,6}(\s|$)/.exec(line))) {
      var attr = /\s\{[^}]*\}\s*$/.exec(line);
      if (attr) { sp.add(0, attr.index, 'h'); sp.add(attr.index + 1, line.length, 'mt'); }
      else sp.add(0, line.length, 'h');
      return;
    }
    if (/^\s*\$\$\s*$/.test(line)) { st.mode = 'math'; sp.add(0, line.length, 'm'); return; }
    if (/^\s*(\*\s*){3,}$|^\s*(-\s*){3,}$|^\s*(_\s*){3,}$/.test(line)) { sp.add(0, line.length, 'p'); return; }
    var start = line.indexOf('<!--');
    if (start >= 0 && line.indexOf('-->', start) < 0) {
      sp.add(start, line.length, 'c'); st.mode = 'comment';
      return mdInline(line.slice(0, start), sp);
    }
    if ((m = /^(\s*)(>+\s?)/.exec(line))) sp.add(m[1].length, m[1].length + m[2].length, 'p');
    if ((m = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s)?/.exec(line))) {
      sp.add(m[1].length, m[1].length + m[2].length + (m[4] ? m[3].length + m[4].length - 1 : 0), 'p');
    }
    if ((m = /^\s*\|.*\|\s*$/.exec(line))) {
      eachMatch(/\|/g, line, function (mm) { sp.add(mm.index, mm.index + 1, 'p'); });
      if (/^[\s|:-]+$/.test(line)) { sp.add(0, line.length, 'p'); return; }
    }
    mdInline(line, sp);
  }

  /* ---------------- entry points ---------------- */

  var EXT = {
    r: 'r', R: 'r', qmd: 'quarto', Qmd: 'quarto', rmd: 'quarto', Rmd: 'quarto', RMD: 'quarto',
    md: 'markdown', markdown: 'markdown', yml: 'yaml', yaml: 'yaml', bib: 'bibtex', tex: 'latex',
    py: 'python', sh: 'bash', sql: 'sql', js: 'js', Rprofile: 'r'
  };

  function langFromFilename(name) {
    if (!name) return 'text';
    var base = String(name).split(/[\\/]/).pop();
    if (/^_quarto\.ya?ml$/.test(base)) return 'yaml';
    if (base === '.Rprofile') return 'r';
    var m = /\.([A-Za-z0-9]+)$/.exec(base);
    return m && EXT[m[1]] ? EXT[m[1]] : 'text';
  }

  function highlightLines(lines, lang) {
    var st = { mode: 'md' }, out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], sp = new Spans(line.length);
      if (line.length > 5000) { out.push([]); continue; }   // very long lines stay plain
      switch (lang) {
        case 'r': rLine(line, st, sp); break;
        case 'quarto': case 'markdown': mdLine(line, st, sp, i); break;
        case 'yaml': yamlLine(line, st, sp); break;
        case 'bibtex': bibLine(line, st, sp); break;
        case 'latex': texLine(line, st, sp); break;
        case 'text': break;
        default: genericLine(line, st, sp, lang);
      }
      out.push(sp.done());
    }
    return out;
  }

  return { highlightLines: highlightLines, langFromFilename: langFromFilename };
});
