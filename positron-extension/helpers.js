'use strict';

const fs = require('fs');
const path = require('path');

const SUPPORTED_EXTENSIONS = new Set([
  '.qmd', '.rmd', '.md', '.markdown',
  '.r', '.yml', '.yaml', '.bib', '.tex', '.txt',
  '.docx',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'
]);

/**
 * Normalize a file path to forward slashes for portable R strings.
 */
function normalizeRPath(filePath) {
  return String(filePath || '').replace(/\\/g, '/');
}

/**
 * Safely encode a JS string as an R double-quoted string literal.
 */
function rQuote(value) {
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

/**
 * Wrap an R expression with a helpful check that `worddiff` is installed.
 */
function wrapWithInstallCheck(expr) {
  return (
    'if (!requireNamespace("worddiff", quietly = TRUE)) ' +
    'stop("Install the worddiff R package first: pak::pak(\\"benmarwick/worddiff\\")", call. = FALSE) ' +
    'else ' + expr
  );
}

/**
 * Build an R call to worddiff::word_diff().
 */
function buildWordDiffCode(filePath, options) {
  const opts = options || {};
  const args = [];
  if (filePath) {
    args.push(rQuote(normalizeRPath(filePath)));
  }
  if (opts.base) {
    args.push(`base = ${rQuote(opts.base)}`);
  }
  if (opts.threeWay) {
    args.push('three_way = TRUE');
  }
  if (opts.viewer && opts.viewer !== 'auto') {
    args.push(`viewer = ${rQuote(opts.viewer)}`);
  }
  return wrapWithInstallCheck(`worddiff::word_diff(${args.join(', ')})`);
}

/**
 * Build an R call to worddiff::checkpoint().
 */
function buildCheckpointCode(repoPath) {
  const arg = repoPath ? `repo = ${rQuote(normalizeRPath(repoPath))}` : '';
  return wrapWithInstallCheck(`worddiff::checkpoint(${arg})`);
}

/**
 * Build an R call to worddiff::checkpoint_remove().
 */
function buildCheckpointRemoveCode(repoPath) {
  const arg = repoPath ? `repo = ${rQuote(normalizeRPath(repoPath))}` : '';
  return wrapWithInstallCheck(`worddiff::checkpoint_remove(${arg})`);
}

/**
 * Build an R call to worddiff::diff_save(worddiff::diff_refs(...), out).
 */
function buildSaveHtmlCode(filePath, outputPath, baseRef) {
  const refArgs = [rQuote(normalizeRPath(filePath))];
  if (baseRef) {
    refArgs.push(`base = ${rQuote(baseRef)}`);
  }
  const inner = `worddiff::diff_refs(${refArgs.join(', ')})`;
  const call = `worddiff::diff_save(${inner}, ${rQuote(normalizeRPath(outputPath))})`;
  return wrapWithInstallCheck(call);
}

/**
 * Check whether a file path has an extension supported by worddiff.
 */
function isSupportedFile(filePath) {
  if (!filePath) return false;
  const ext = path.extname(String(filePath)).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

/**
 * Walk upward from startPath to locate the git directory (supporting worktrees).
 */
function findGitDir(startPath) {
  if (!startPath) return null;
  let dir = path.resolve(startPath);
  try {
    if (fs.existsSync(dir) && fs.statSync(dir).isFile()) {
      dir = path.dirname(dir);
    }
  } catch (_) {
    return null;
  }

  for (let depth = 0; depth < 32; depth++) {
    const dotGit = path.join(dir, '.git');
    try {
      if (fs.existsSync(dotGit)) {
        const stat = fs.statSync(dotGit);
        if (stat.isDirectory()) {
          return dotGit;
        }
        if (stat.isFile()) {
          const content = fs.readFileSync(dotGit, 'utf8').trim();
          const match = /^gitdir:\s*(.+)$/i.exec(content);
          if (match) {
            return path.resolve(dir, match[1].trim());
          }
        }
      }
    } catch (_) {
      return null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Resolve the common git dir (for worktrees where refs live in commondir).
 */
function resolveCommonGitDir(gitDir) {
  if (!gitDir) return null;
  const commonFile = path.join(gitDir, 'commondir');
  try {
    if (fs.existsSync(commonFile)) {
      const rel = fs.readFileSync(commonFile, 'utf8').trim();
      if (rel) return path.resolve(gitDir, rel);
    }
  } catch (_) {
    // Fall back to gitDir itself
  }
  return gitDir;
}

/**
 * Return true if refs/worddiff/checkpoint exists (loose or packed) for startPath.
 */
function hasCheckpoint(startPath) {
  const gitDir = findGitDir(startPath);
  if (!gitDir) return false;
  const dirs = [gitDir];
  const commonDir = resolveCommonGitDir(gitDir);
  if (commonDir && commonDir !== gitDir) dirs.push(commonDir);

  for (const d of dirs) {
    const loose = path.join(d, 'refs', 'worddiff', 'checkpoint');
    try {
      if (fs.existsSync(loose)) return true;
    } catch (_) {
      // ignore
    }
    const packed = path.join(d, 'packed-refs');
    try {
      if (fs.existsSync(packed)) {
        const text = fs.readFileSync(packed, 'utf8');
        if (/(?:^|\r?\n)[0-9a-f]{40}\s+refs\/worddiff\/checkpoint(?:\r?\n|$)/.test(text)) {
          return true;
        }
      }
    } catch (_) {
      // ignore
    }
  }
  return false;
}

module.exports = {
  SUPPORTED_EXTENSIONS,
  normalizeRPath,
  rQuote,
  wrapWithInstallCheck,
  buildWordDiffCode,
  buildCheckpointCode,
  buildCheckpointRemoveCode,
  buildSaveHtmlCode,
  isSupportedFile,
  findGitDir,
  resolveCommonGitDir,
  hasCheckpoint
};
