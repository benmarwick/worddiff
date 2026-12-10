'use strict';

const path = require('path');
const vscode = require('vscode');
const {
  buildWordDiffCode,
  buildCheckpointCode,
  buildCheckpointRemoveCode,
  buildSaveHtmlCode,
  findGitDir,
  hasCheckpoint
} = require('./helpers');

/**
 * Safely acquire the Positron extension API if running inside Positron.
 */
function tryAcquirePositronApi() {
  if (typeof globalThis.acquirePositronApi === 'function') {
    try {
      return globalThis.acquirePositronApi();
    } catch (_) {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Extract a local file system path from a command argument (Uri, SCM resource, or active editor).
 */
function resolveTargetFile(arg) {
  if (arg) {
    if (arg.resourceUri && arg.resourceUri.fsPath) {
      return arg.resourceUri.fsPath;
    }
    if (arg.fsPath) {
      return arg.fsPath;
    }
    if (typeof arg === 'string') {
      return arg;
    }
  }
  const editor = vscode.window.activeTextEditor;
  if (editor && editor.document && editor.document.uri && editor.document.uri.scheme === 'file') {
    return editor.document.uri.fsPath;
  }
  // Support custom editors (e.g. image preview tabs) via active tab input
  const activeTab = vscode.window.tabGroups &&
    vscode.window.tabGroups.activeTabGroup &&
    vscode.window.tabGroups.activeTabGroup.activeTab;
  if (activeTab && activeTab.input && activeTab.input.uri && activeTab.input.uri.scheme === 'file') {
    return activeTab.input.uri.fsPath;
  }
  return null;
}

/**
 * Resolve the primary workspace folder path (or the directory of the active file).
 */
function resolveWorkspaceDir(filePath) {
  if (filePath) {
    return path.dirname(filePath);
  }
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0 && folders[0].uri && folders[0].uri.fsPath) {
    return folders[0].uri.fsPath;
  }
  return null;
}

/**
 * Optionally save an unsaved document before diffing, per `worddiff.saveBeforeDiff`.
 * Returns false if the user cancelled the prompt.
 */
async function handleUnsavedDocument(filePath) {
  if (!filePath) return true;
  const doc = (vscode.workspace.textDocuments || []).find(
    (d) => d.uri && d.uri.scheme === 'file' && d.uri.fsPath === filePath
  );
  if (!doc || !doc.isDirty) return true;

  const cfg = vscode.workspace.getConfiguration('worddiff');
  const mode = cfg.get('saveBeforeDiff', 'prompt');
  if (mode === 'always') {
    await doc.save();
    return true;
  }
  if (mode === 'never') {
    return true;
  }

  const name = path.basename(filePath);
  const choice = await vscode.window.showInformationMessage(
    `Save unsaved changes in ${name} before opening worddiff?`,
    'Save & Diff',
    'Diff Saved File'
  );
  if (!choice) return false;
  if (choice === 'Save & Diff') {
    await doc.save();
  }
  return true;
}

/**
 * Execute R code in Positron's active R console, falling back to an R terminal in VS Code.
 */
async function executeRCode(code, label) {
  const positron = tryAcquirePositronApi();
  if (positron && positron.runtime && typeof positron.runtime.executeCode === 'function') {
    try {
      await positron.runtime.executeCode('r', code, true);
      return true;
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      vscode.window.showErrorMessage(
        `Worddiff could not run in the R console (${label}): ${msg}. Start an R session in Positron and try again.`
      );
      return false;
    }
  }

  // Fallback for standard VS Code: send to an existing R terminal or create one
  const terminals = vscode.window.terminals || [];
  let rTerm = terminals.find((t) => /\bR\b/i.test(t.name));
  if (!rTerm) {
    rTerm = vscode.window.createTerminal('Worddiff (R)');
    rTerm.show(true);
    rTerm.sendText(`Rscript -e ${JSON.stringify(code)}`, true);
    return true;
  }
  rTerm.show(true);
  rTerm.sendText(code, true);
  return true;
}

function getViewerSetting() {
  const cfg = vscode.workspace.getConfiguration('worddiff');
  return cfg.get('viewer', 'auto');
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'worddiff.openMenu';
  context.subscriptions.push(statusBar);

  function refreshStatusBar() {
    const cfg = vscode.workspace.getConfiguration('worddiff');
    if (!cfg.get('showStatusBar', true)) {
      statusBar.hide();
      return;
    }
    const target = resolveTargetFile(null);
    const dir = resolveWorkspaceDir(target);
    if (!dir || !findGitDir(dir)) {
      statusBar.hide();
      return;
    }
    const checkpointActive = hasCheckpoint(dir);
    if (checkpointActive) {
      statusBar.text = '$(bookmark) Worddiff: Checkpoint';
      statusBar.tooltip = 'Worddiff checkpoint is active — click for diff and checkpoint actions';
    } else {
      statusBar.text = '$(diff) Worddiff';
      statusBar.tooltip = 'Open Worddiff menu (Ctrl+Alt+D / Cmd+Alt+D to diff active file)';
    }
    statusBar.show();
  }

  async function runDiff(arg, extraOpts) {
    const filePath = resolveTargetFile(arg);
    if (!filePath) {
      vscode.window.showWarningMessage('Open or select a file inside a git repository to diff with worddiff.');
      return;
    }
    const proceed = await handleUnsavedDocument(filePath);
    if (!proceed) return;

    const opts = Object.assign({ viewer: getViewerSetting() }, extraOpts || {});
    const code = buildWordDiffCode(filePath, opts);
    await executeRCode(code, path.basename(filePath));
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('worddiff.diffActiveFile', async (arg) => {
      await runDiff(arg, {});
    }),

    vscode.commands.registerCommand('worddiff.diffAgainstCheckpoint', async (arg) => {
      const filePath = resolveTargetFile(arg);
      const dir = resolveWorkspaceDir(filePath);
      if (dir && !hasCheckpoint(dir)) {
        const pick = await vscode.window.showWarningMessage(
          'No worddiff checkpoint is currently set in this repository.',
          'Set Checkpoint Now',
          'Diff Against HEAD Instead'
        );
        if (pick === 'Set Checkpoint Now') {
          await executeRCode(buildCheckpointCode(dir), 'checkpoint');
          setTimeout(refreshStatusBar, 1200);
        } else if (pick === 'Diff Against HEAD Instead') {
          await runDiff(arg, {});
        }
        return;
      }
      await runDiff(arg, { base: 'CHECKPOINT' });
    }),

    vscode.commands.registerCommand('worddiff.diffThreeWay', async (arg) => {
      await runDiff(arg, { threeWay: true });
    }),

    vscode.commands.registerCommand('worddiff.setCheckpoint', async (arg) => {
      const filePath = resolveTargetFile(arg);
      const dir = resolveWorkspaceDir(filePath);
      const ok = await executeRCode(buildCheckpointCode(dir), 'checkpoint');
      if (ok) {
        setTimeout(refreshStatusBar, 1200);
      }
    }),

    vscode.commands.registerCommand('worddiff.removeCheckpoint', async (arg) => {
      const filePath = resolveTargetFile(arg);
      const dir = resolveWorkspaceDir(filePath);
      const ok = await executeRCode(buildCheckpointRemoveCode(dir), 'checkpoint_remove');
      if (ok) {
        setTimeout(refreshStatusBar, 1200);
      }
    }),

    vscode.commands.registerCommand('worddiff.saveHtml', async (arg) => {
      const filePath = resolveTargetFile(arg);
      if (!filePath) {
        vscode.window.showWarningMessage('Open or select a file to export a self-contained HTML diff.');
        return;
      }
      const proceed = await handleUnsavedDocument(filePath);
      if (!proceed) return;

      const parsed = path.parse(filePath);
      const defaultUri = vscode.Uri.file(path.join(parsed.dir, `${parsed.name}-diff.html`));
      const outUri = await vscode.window.showSaveDialog({
        defaultUri,
        filters: { 'HTML files': ['html'] },
        saveLabel: 'Export HTML Diff'
      });
      if (!outUri || !outUri.fsPath) return;

      const dir = resolveWorkspaceDir(filePath);
      const baseRef = dir && hasCheckpoint(dir) ? 'CHECKPOINT' : undefined;
      const code = buildSaveHtmlCode(filePath, outUri.fsPath, baseRef);
      await executeRCode(code, 'diff_save');
    }),

    vscode.commands.registerCommand('worddiff.openMenu', async () => {
      const filePath = resolveTargetFile(null);
      const dir = resolveWorkspaceDir(filePath);
      const checkpointActive = Boolean(dir && hasCheckpoint(dir));
      const fileHint = filePath ? path.basename(filePath) : 'active file';

      const items = [
        {
          label: '$(diff) Diff Active File',
          description: fileHint,
          detail: 'Compare the last commit against the working tree in worddiff',
          command: 'worddiff.diffActiveFile'
        },
        {
          label: '$(git-compare) Diff Against Checkpoint',
          description: checkpointActive ? 'checkpoint active' : 'no checkpoint set',
          detail: 'Compare against refs/worddiff/checkpoint',
          command: 'worddiff.diffAgainstCheckpoint'
        },
        {
          label: '$(git-merge) Three-Way Diff Active File',
          description: fileHint,
          detail: 'Compare mine, base, and theirs side by side',
          command: 'worddiff.diffThreeWay'
        },
        {
          label: '$(bookmark) Set Checkpoint',
          description: checkpointActive ? 'update snapshot' : 'snapshot working tree',
          detail: 'Snapshot working tree without committing or staging',
          command: 'worddiff.setCheckpoint'
        }
      ];

      if (checkpointActive) {
        items.push({
          label: '$(trash) Remove Checkpoint',
          description: 'delete refs/worddiff/checkpoint',
          detail: 'Remove the current worddiff checkpoint',
          command: 'worddiff.removeCheckpoint'
        });
      }

      items.push({
        label: '$(export) Export Self-Contained HTML Diff...',
        description: fileHint,
        detail: 'Save a single shareable HTML file with outline, risk flags, and meaning rules',
        command: 'worddiff.saveHtml'
      });

      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: 'Choose a Worddiff action'
      });
      if (selected) {
        await vscode.commands.executeCommand(selected.command);
      }
    }),

    vscode.window.onDidChangeActiveTextEditor(refreshStatusBar),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('worddiff')) refreshStatusBar();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshStatusBar)
  );

  // Watch .git/refs/worddiff/checkpoint so the status bar updates immediately
  const watcher = vscode.workspace.createFileSystemWatcher('**/.git/refs/worddiff/checkpoint');
  watcher.onDidCreate(refreshStatusBar);
  watcher.onDidChange(refreshStatusBar);
  watcher.onDidDelete(refreshStatusBar);
  context.subscriptions.push(watcher);

  refreshStatusBar();
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
  tryAcquirePositronApi,
  resolveTargetFile
};
