import * as vscode from 'vscode';
import * as path from 'path';
import { execSync } from 'child_process';
import { logger } from '../logger';

const DBT_MODEL_GLOB = '**/models/**/*.{sql,yml,yaml}';

export class DbtChangeDetector {
  private watchedFiles = new Set<string>();
  private watcher: vscode.FileSystemWatcher | undefined;

  constructor(private readonly projectRoot: string) {}

  /**
   * Returns absolute paths of changed dbt model files.
   * Primary: git diff --name-only HEAD (unstaged + staged changes).
   * Fallback: files watched via VS Code FileSystemWatcher since activation.
   */
  async getChangedFiles(): Promise<string[]> {
    const gitFiles = this.getGitDiffFiles();
    if (gitFiles.length > 0) {
      logger.info(`Change detector: ${gitFiles.length} file(s) from git diff`);
      return gitFiles;
    }

    const watched = Array.from(this.watchedFiles);
    if (watched.length > 0) {
      logger.info(`Change detector: ${watched.length} file(s) from file watcher`);
      return watched;
    }

    logger.warn('Change detector: no changed dbt files found');
    return [];
  }

  /** Start watching for file saves (used when no git repo). */
  startWatcher(): vscode.Disposable {
    this.watcher = vscode.workspace.createFileSystemWatcher(DBT_MODEL_GLOB);
    this.watcher.onDidChange(uri => this.watchedFiles.add(uri.fsPath));
    this.watcher.onDidCreate(uri => this.watchedFiles.add(uri.fsPath));
    return this.watcher;
  }

  /** Clear the watcher's tracked files (call after a run completes). */
  clearWatchedFiles(): void {
    this.watchedFiles.clear();
  }

  private getGitDiffFiles(): string[] {
    try {
      // Get the actual git repository root — git diff paths are relative to this
      const gitRoot = execSync('git rev-parse --show-toplevel', {
        cwd: this.projectRoot,
        encoding: 'utf8',
        timeout: 5000,
      }).trim();

      // Unstaged changes against HEAD
      const unstaged = execSync('git diff --name-only HEAD', {
        cwd: gitRoot,
        encoding: 'utf8',
        timeout: 5000,
      }).trim();

      // Staged changes
      const staged = execSync('git diff --name-only --cached', {
        cwd: gitRoot,
        encoding: 'utf8',
        timeout: 5000,
      }).trim();

      const lines = new Set([
        ...unstaged.split('\n'),
        ...staged.split('\n'),
      ]);

      return Array.from(lines)
        .filter(f => f && isDbtModelFile(f))
        .map(f => path.resolve(gitRoot, f));   // ← resolve from git root, not projectRoot
    } catch (err) {
      logger.debug(`git diff failed (possibly not a git repo): ${String(err)}`);
      return [];
    }
  }

  dispose(): void {
    this.watcher?.dispose();
  }
}

function isDbtModelFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    (lower.endsWith('.sql') || lower.endsWith('.yml') || lower.endsWith('.yaml')) &&
    lower.includes('models/')
  );
}
