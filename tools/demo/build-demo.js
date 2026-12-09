// Builds standalone demo pages from a git repo, mirroring what the R side sends.
// Usage: node tools/demo/build-demo.js REPO OUTDIR
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const repo = process.argv[2], outDir = process.argv[3];
const lib = path.join(__dirname, '../../inst/htmlwidgets/lib/worddiff');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (unix) => { const d = new Date(unix * 1000); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };

function commits(file) {
  const raw = execFileSync('git', ['-C', repo, 'log', '--follow', '-M', '-z', '--format=%x1e%H%x1f%h%x1f%at%x1f%an%x1f%s', '--numstat', '--', file]);
  const txt = Buffer.from(raw.map(b => (b === 0 ? 0x1d : b))).toString('utf8');
  return txt.split('\x1e').filter(Boolean).map(rec => {
    const [head, rest = ''] = rec.split('\x1d\n');
    const [sha, short, at, author, subject] = head.replace(/\x1d$/, '').split('\x1f');
    const parts = rest.split('\x1d');
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(parts[0] || '');
    let p = file, lines = 0;
    if (m) { p = m[3] !== '' ? m[3] : parts[2]; lines = (+m[1] || 0) + (+m[2] || 0); }
    return { ref: sha, short, date: day(+at), subject, author, lines, path: p };
  });
}
const show = (ref, p) => { try { return git('show', ref + ':' + p); } catch (e) { return null; } };
const label = c => [c.short, c.date, c.subject, c.author].join(' · ');

function page(title, payload) {
  const css = fs.readFileSync(path.join(lib, 'worddiff.css'), 'utf8');
  const js = ['worddiff-engine.js', 'worddiff-highlight.js', 'worddiff-meaning.js', 'worddiff-view.js'].map(f => fs.readFileSync(path.join(lib, f), 'utf8'));
  const json = JSON.stringify(payload).replace(/<\//g, '<\\/');
  return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title + '</title><style>html,body{height:100%;margin:0}#wd{height:100vh}</style><style>' + css + '</style></head><body>' +
    '<div id="wd"></div>' + js.map(s => '<script>' + s + '</script>').join('') +
    '<script type="application/json" id="wd-data">' + json + '</script>' +
    '<script>Worddiff.render(document.getElementById("wd"), JSON.parse(document.getElementById("wd-data").textContent));</script></body></html>';
}

fs.mkdirSync(outDir, { recursive: true });
const qmd = 'analysis/chapter-2.qmd';
const hist = commits(qmd);
const base = hist.find(c => c.subject === 'Add 2020 field season');
const wt = fs.readFileSync(path.join(repo, qmd), 'utf8');

const two = {
  mode: 'two', filename: qmd, lang: 'quarto',
  panes: [
    { text: show(base.ref, base.path), label: base.short, sublabel: [base.date, base.subject, base.author].join(' · ') + (base.path !== qmd ? ' · as ' + base.path : ''), ref: base.ref, path: base.path },
    { text: wt, label: 'Working tree', sublabel: 'on disk', ref: 'WORKTREE', path: qmd, editable: true }
  ],
  options: {},
  history: { commits: hist.map(({ path, ...c }) => c), base: base.ref, compare: 'WORKTREE', worktree: true }
};
fs.writeFileSync(path.join(outDir, 'demo-qmd.html'), page('chapter-2.qmd', two));

const trackPayload = JSON.parse(JSON.stringify(two));
trackPayload.options.view = 'track';
fs.writeFileSync(path.join(outDir, 'demo-track.html'), page('track changes', trackPayload));

const rHist = commits('R/fit-models.R');
const r0 = rHist[rHist.length - 1], r1 = rHist[0];
fs.writeFileSync(path.join(outDir, 'demo-r.html'), page('fit-models.R', {
  mode: 'two', filename: 'R/fit-models.R', lang: 'r',
  panes: [
    { text: show(r0.ref, 'R/fit-models.R'), label: r0.short, sublabel: [r0.date, r0.subject].join(' · '), ref: r0.ref },
    { text: show(r1.ref, 'R/fit-models.R'), label: r1.short, sublabel: [r1.date, r1.subject].join(' · '), ref: r1.ref }
  ],
  options: {}
}));

const mb = git('merge-base', 'main', 'coauthor').trim();
const mine = git('rev-parse', '--short', 'main').trim(), theirs = git('rev-parse', '--short', 'coauthor').trim();
fs.writeFileSync(path.join(outDir, 'demo-three.html'), page('three-way', {
  mode: 'three', filename: qmd, lang: 'quarto',
  panes: [
    { text: show('main', qmd), label: 'main', sublabel: mine + ' · Tighten artefact summary' },
    { text: show(mb, 'analysis/chapter-2.qmd'), label: 'Merge base', sublabel: mb.slice(0, 7) + ' · Revise results paragraph' },
    { text: show('coauthor', 'analysis/chapter-2.qmd'), label: 'coauthor', sublabel: theirs + ' · Co-author edits' }
  ],
  options: {}
}));
console.log('wrote', fs.readdirSync(outDir).join(', '));
