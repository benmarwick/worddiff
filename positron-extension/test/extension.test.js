'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const helpers = require('../helpers');

test('rQuote and normalizeRPath safely encode Windows paths and special characters', () => {
  assert.equal(helpers.normalizeRPath('D:\\worddiff\\paper.qmd'), 'D:/worddiff/paper.qmd');
  assert.equal(helpers.rQuote('a"b\\c\nd'), '"a\\"b\\\\c\\nd"');
});

test('buildWordDiffCode generates expected R calls with install check', () => {
  const basic = helpers.buildWordDiffCode('D:\\proj\\paper.qmd');
  assert.match(basic, /requireNamespace\("worddiff", quietly = TRUE\)/);
  assert.match(basic, /worddiff::word_diff\("D:\/proj\/paper\.qmd"\)$/);

  const cp = helpers.buildWordDiffCode('D:\\proj\\paper.qmd', { base: 'CHECKPOINT', viewer: 'browser' });
  assert.match(cp, /worddiff::word_diff\("D:\/proj\/paper\.qmd", base = "CHECKPOINT", viewer = "browser"\)$/);

  const three = helpers.buildWordDiffCode('/tmp/a.R', { threeWay: true, viewer: 'auto' });
  assert.match(three, /worddiff::word_diff\("\/tmp\/a\.R", three_way = TRUE\)$/);
  assert.doesNotMatch(three, /viewer =/);
});

test('buildCheckpointCode, buildCheckpointRemoveCode, and buildSaveHtmlCode produce valid R calls', () => {
  assert.match(
    helpers.buildCheckpointCode('D:\\repo'),
    /worddiff::checkpoint\(repo = "D:\/repo"\)$/
  );
  assert.match(
    helpers.buildCheckpointRemoveCode(),
    /worddiff::checkpoint_remove\(\)$/
  );
  assert.match(
    helpers.buildSaveHtmlCode('D:\\repo\\a.qmd', 'D:\\out\\a-diff.html', 'CHECKPOINT'),
    /worddiff::diff_save\(worddiff::diff_refs\("D:\/repo\/a\.qmd", base = "CHECKPOINT"\), "D:\/out\/a-diff\.html"\)$/
  );
});

test('isSupportedFile recognizes Quarto, R, LaTeX, docx, and image extensions', () => {
  for (const ok of ['a.qmd', 'a.Rmd', 'a.MD', 'script.R', 'refs.bib', 'ms.docx', 'fig.PNG', 'plot.svg']) {
    assert.equal(helpers.isSupportedFile(ok), true, `expected ${ok} supported`);
  }
  for (const no of ['archive.zip', 'data.rds', '', null]) {
    assert.equal(helpers.isSupportedFile(no), false, `expected ${no} unsupported`);
  }
});

test('findGitDir and hasCheckpoint detect loose refs, packed refs, and worktrees', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ext-test-'));
  try {
    const gitDir = path.join(root, '.git');
    const subDir = path.join(root, 'chapters');
    fs.mkdirSync(path.join(gitDir, 'refs', 'worddiff'), { recursive: true });
    fs.mkdirSync(subDir, { recursive: true });
    const filePath = path.join(subDir, 'ch1.qmd');
    fs.writeFileSync(filePath, '# Hello\n');

    assert.equal(helpers.findGitDir(filePath), gitDir);
    assert.equal(helpers.hasCheckpoint(filePath), false);

    // Loose checkpoint ref
    const looseRef = path.join(gitDir, 'refs', 'worddiff', 'checkpoint');
    fs.writeFileSync(looseRef, '0123456789abcdef0123456789abcdef01234567\n');
    assert.equal(helpers.hasCheckpoint(filePath), true);

    // Packed checkpoint ref
    fs.unlinkSync(looseRef);
    assert.equal(helpers.hasCheckpoint(filePath), false);
    fs.writeFileSync(
      path.join(gitDir, 'packed-refs'),
      '# pack-refs with: peeled\n0123456789abcdef0123456789abcdef01234567 refs/worddiff/checkpoint\n'
    );
    assert.equal(helpers.hasCheckpoint(filePath), true);

    // Git worktree file pointer
    const wtRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ext-wt-'));
    try {
      const wtGitDir = path.join(gitDir, 'worktrees', 'wt1');
      fs.mkdirSync(wtGitDir, { recursive: true });
      fs.writeFileSync(path.join(wtGitDir, 'commondir'), '../..\n');
      fs.writeFileSync(path.join(wtRoot, '.git'), `gitdir: ${wtGitDir}\n`);
      assert.equal(helpers.findGitDir(wtRoot), wtGitDir);
      assert.equal(helpers.hasCheckpoint(wtRoot), true);
    } finally {
      fs.rmSync(wtRoot, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('extension commands execute via Positron runtime API and update status bar', async () => {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-ext-mock-'));
  const gitDir = path.join(repoDir, '.git');
  fs.mkdirSync(path.join(gitDir, 'refs', 'worddiff'), { recursive: true });
  const qmdPath = path.join(repoDir, 'paper.qmd');
  fs.writeFileSync(qmdPath, '# Intro\n');

  const registered = new Map();
  const executed = [];
  let statusBarState = { text: '', visible: false };
  let saved = false;

  const mockDoc = {
    uri: { scheme: 'file', fsPath: qmdPath },
    isDirty: true,
    save: async () => { saved = true; mockDoc.isDirty = false; return true; }
  };

  const mockVscode = {
    StatusBarAlignment: { Right: 2 },
    Uri: { file: (p) => ({ scheme: 'file', fsPath: p }) },
    window: {
      activeTextEditor: { document: mockDoc },
      tabGroups: { activeTabGroup: { activeTab: null } },
      terminals: [],
      createStatusBarItem: () => ({
        command: '',
        text: '',
        tooltip: '',
        show() { statusBarState = { text: this.text, visible: true }; },
        hide() { statusBarState = { text: this.text, visible: false }; },
        dispose() {}
      }),
      showInformationMessage: async () => 'Save & Diff',
      showWarningMessage: async () => undefined,
      showErrorMessage: async () => undefined,
      showSaveDialog: async () => ({ fsPath: path.join(repoDir, 'paper-diff.html') }),
      showQuickPick: async () => undefined,
      onDidChangeActiveTextEditor: () => ({ dispose() {} })
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: repoDir } }],
      textDocuments: [mockDoc],
      getConfiguration: () => ({
        get: (key, def) => {
          if (key === 'viewer') return 'pane';
          if (key === 'saveBeforeDiff') return 'prompt';
          return def;
        }
      }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
      createFileSystemWatcher: () => ({
        onDidCreate: () => ({ dispose() {} }),
        onDidChange: () => ({ dispose() {} }),
        onDidDelete: () => ({ dispose() {} }),
        dispose() {}
      })
    },
    commands: {
      registerCommand: (id, fn) => { registered.set(id, fn); return { dispose() {} }; },
      executeCommand: async (id, ...args) => registered.get(id)(...args)
    }
  };

  const origLoad = Module._load;
  const origAcquire = globalThis.acquirePositronApi;
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return mockVscode;
    return origLoad.apply(this, arguments);
  };
  globalThis.acquirePositronApi = () => ({
    runtime: {
      executeCode: async (lang, code, focus) => {
        executed.push({ lang, code, focus });
      }
    }
  });

  try {
    const extPath = require.resolve('../extension');
    delete require.cache[extPath];
    const ext = require('../extension');
    const context = { subscriptions: [] };
    ext.activate(context);

    assert.equal(statusBarState.visible, true);
    assert.match(statusBarState.text, /Worddiff/);

    // 1. Diff active file (with dirty prompt -> Save & Diff)
    await registered.get('worddiff.diffActiveFile')();
    assert.equal(saved, true);
    assert.equal(executed.length, 1);
    assert.equal(executed[0].lang, 'r');
    assert.match(executed[0].code, /worddiff::word_diff\(".*paper\.qmd", viewer = "pane"\)$/);

    // 2. Three-way diff
    await registered.get('worddiff.diffThreeWay')();
    assert.match(executed[1].code, /three_way = TRUE/);

    // 3. Diff against checkpoint (once checkpoint ref exists)
    fs.writeFileSync(path.join(gitDir, 'refs', 'worddiff', 'checkpoint'), 'a'.repeat(40) + '\n');
    await registered.get('worddiff.diffAgainstCheckpoint')();
    assert.match(executed[2].code, /base = "CHECKPOINT"/);

    // 4. Export self-contained HTML diff
    await registered.get('worddiff.saveHtml')();
    assert.match(executed[3].code, /worddiff::diff_save\(worddiff::diff_refs\(.*base = "CHECKPOINT"\), ".*paper-diff\.html"\)$/);

    // 5. Set & remove checkpoint
    await registered.get('worddiff.setCheckpoint')();
    assert.match(executed[4].code, /worddiff::checkpoint\(/);
    await registered.get('worddiff.removeCheckpoint')();
    assert.match(executed[5].code, /worddiff::checkpoint_remove\(/);
  } finally {
    Module._load = origLoad;
    if (origAcquire === undefined) delete globalThis.acquirePositronApi;
    else globalThis.acquirePositronApi = origAcquire;
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});
