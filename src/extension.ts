import * as vscode from 'vscode';
import * as path from 'path';
import { initLogger, logger } from './logger';
import { GovernanceDB } from './db';
import { WebviewManager } from './panel';
import { AgentOrchestrator } from './agent/orchestrator';
import { createApiClient } from './api/httpClient';

export function activate(context: vscode.ExtensionContext): void {
  initLogger(context);
  logger.info('Governance Agent extension activating…');

  // ── Configuration ───────────────────────────────────────────────────────
  const cfg = vscode.workspace.getConfiguration('governanceAgent');

  const dbPath = cfg.get<string>('dbPath')?.trim() ||
    path.join(context.globalStorageUri.fsPath, 'governance.db');

  const useMock     = cfg.get<boolean>('useMockApi') ?? true;
  const apiBaseUrl  = cfg.get<string>('apiBaseUrl')?.trim() ?? '';
  const copilotFam  = cfg.get<string>('copilotFamily')?.trim() || 'gpt-4o';
  const dbtRoot     = cfg.get<string>('dbtProjectRoot')?.trim() ||
    (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd());

  // ── Core objects ────────────────────────────────────────────────────────
  const db    = new GovernanceDB(dbPath);
  const api   = createApiClient(useMock, apiBaseUrl);
  const panel = new WebviewManager(db, context);
  const orch  = new AgentOrchestrator(db, api, panel, dbtRoot, copilotFam);

  panel.setCallbacks(
    () => orch.run(),
    () => orch.cancel()
  );

  // ── Sidebar WebviewViewProvider ─────────────────────────────────────────
  // This makes the shield icon appear in the Activity Bar automatically.
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      'governance-agent.dashboard',
      {
        resolveWebviewView(webviewView: vscode.WebviewView) {
          panel.resolveWebviewView(webviewView);
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );

  // ── Commands ────────────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand('governance-agent.open', () => {
      vscode.commands.executeCommand('governance-agent.dashboard.focus');
    }),

    vscode.commands.registerCommand('governance-agent.run', async () => {
      vscode.commands.executeCommand('governance-agent.dashboard.focus');
      try {
        await orch.run();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error('Agent run failed', err);
        vscode.window.showErrorMessage(`Governance Agent: ${msg}`);
      }
    }),

    vscode.commands.registerCommand('governance-agent.cancel', () => {
      orch.cancel();
    }),

    vscode.commands.registerCommand('governance-agent.reset', () => {
      db.clearAllEvents();
      panel.postDataRefresh();
      vscode.window.showInformationMessage('Governance Agent: Database reset.');
      logger.info('Database cleared by user');
    })
  );

  // ── Status bar shortcut ─────────────────────────────────────────────────
  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusItem.text    = '$(shield) Governance';
  statusItem.tooltip = 'Open Governance Agent';
  statusItem.command = 'governance-agent.open';
  statusItem.show();
  context.subscriptions.push(statusItem);

  // ── Cleanup ─────────────────────────────────────────────────────────────
  context.subscriptions.push({
    dispose() {
      panel.dispose();
      db.close();
      logger.info('Governance Agent deactivated');
    },
  });

  logger.info(`Governance Agent ready. DB: ${dbPath} | API: ${useMock ? 'mock' : apiBaseUrl} | Copilot: ${copilotFam}`);
  vscode.window.showInformationMessage('Governance Agent is active — click the shield icon in the Activity Bar.');
}

export function deactivate(): void {
  // subscriptions handle cleanup
}
