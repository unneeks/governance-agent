import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import type { GovernanceDB } from './db';
import type {
  ExtensionToWebviewMessage,
  WebviewToExtensionMessage,
  RecommendationDecision,
  DataRefreshPayload,
} from './types';
import { logger } from './logger';

export class WebviewManager {
  private panel: vscode.WebviewPanel | undefined;
  private sidebarView: vscode.WebviewView | undefined;
  private pendingDecisions = new Map<string, (d: RecommendationDecision) => void>();
  private pendingPrResolver: (() => void) | undefined;
  private onRunCallback: (() => void) | undefined;
  private onCancelCallback: (() => void) | undefined;

  constructor(
    private readonly db: GovernanceDB,
    private readonly context: vscode.ExtensionContext
  ) {}

  /** Returns whichever webview surface is currently available. Sidebar takes priority. */
  private get activeWebview(): vscode.Webview | undefined {
    return this.sidebarView?.webview ?? this.panel?.webview;
  }

  setCallbacks(onRun: () => void, onCancel: () => void): void {
    this.onRunCallback  = onRun;
    this.onCancelCallback = onCancel;
  }

  /**
   * Called by the WebviewViewProvider to serve the Activity Bar sidebar view.
   * This is the primary surface — users will see it without any extra command.
   */
  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.sidebarView = webviewView;

    const distWebview = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [distWebview],
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage((raw: unknown) => {
      this.handleMessage(raw as WebviewToExtensionMessage);
    });

    webviewView.onDidDispose(() => {
      this.sidebarView = undefined;
      this.rejectPendingDecisions();
    });
  }

  /**
   * Opens a standalone editor-column panel (fallback / secondary surface).
   * If the sidebar view is already available, focuses it instead.
   */
  reveal(): void {
    if (this.sidebarView) {
      // Sidebar is preferred — focus it via the built-in command
      vscode.commands.executeCommand('governance-agent.dashboard.focus');
      return;
    }

    if (this.panel) {
      this.panel.reveal();
      return;
    }

    const distWebview = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');

    this.panel = vscode.window.createWebviewPanel(
      'governanceAgent',
      'Governance Agent',
      vscode.ViewColumn.Two,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [distWebview],
      }
    );

    this.panel.webview.html = this.getHtml(this.panel.webview);

    this.panel.webview.onDidReceiveMessage((raw: unknown) => {
      this.handleMessage(raw as WebviewToExtensionMessage);
    });

    this.panel.onDidDispose(() => {
      this.panel = undefined;
      this.rejectPendingDecisions();
    });
  }

  postDataRefresh(): void {
    if (!this.activeWebview) return;
    const payload: DataRefreshPayload = {
      investigations: this.db.getInvestigations(),
      latestState:    this.db.getLatestState(),
      learning:       this.db.getLearningSummary(),
    };
    this.post({ type: 'dataRefresh', payload });
  }

  postProgress(message: string, phase: 'planning' | 'investigating' | 'done'): void {
    this.post({ type: 'agentProgress', message, phase });
  }

  postStreamChunk(investigationId: string, step: string, chunk: string): void {
    this.post({
      type: 'streamChunk',
      investigationId,
      step: step as import('./types').EventType,
      chunk,
    });
  }

  /**
   * Show the global "Commit & Create PR" button in the webview.
   * Resolves when the user clicks it; rejects if the webview is closed.
   */
  awaitPrDecision(changeCount: number, summary: string[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.activeWebview) {
        reject(new Error('No webview available — open the Governance Agent panel first'));
        return;
      }
      this.pendingPrResolver = resolve;
      this.post({ type: 'showPrButton', changeCount, summary });
      logger.info(`Awaiting PR decision — ${changeCount} change(s) ready`);
    });
  }

  /** Notify the webview that the PR was successfully created. */
  postPrCreated(prUrl: string): void {
    this.post({ type: 'prCreated', prUrl });
  }

  awaitDecision(recommendationId: string, investigationId: string): Promise<RecommendationDecision> {
    return new Promise<RecommendationDecision>((resolve, reject) => {
      if (!this.activeWebview) {
        reject(new Error('No webview available — open the Governance Agent panel first'));
        return;
      }

      // Guard: don't await approval if this investigation is already in a terminal state
      const investigation = this.db.getInvestigations()
        .find(inv => inv.investigation_id === investigationId);
      if (investigation?.status === 'resolved' || investigation?.status === 'completed') {
        reject(new Error(`Investigation ${investigationId} is already complete — no approval needed`));
        return;
      }

      this.pendingDecisions.set(recommendationId, resolve);
      this.post({ type: 'awaitDecision', recommendationId, investigationId });
      logger.info(`Awaiting human decision for recommendation: ${recommendationId}`);
    });
  }

  dispose(): void {
    this.panel?.dispose();
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private handleMessage(msg: WebviewToExtensionMessage): void {
    logger.debug(`Webview → extension: ${msg.type}`);
    switch (msg.type) {
      case 'ready':
      case 'requestData':
        this.postDataRefresh();
        break;
      case 'run':
        this.onRunCallback?.();
        break;
      case 'cancel':
        this.onCancelCallback?.();
        break;
      case 'recommendationDecision': {
        const resolver = this.pendingDecisions.get(msg.recommendationId);
        if (resolver) {
          resolver(msg);
          this.pendingDecisions.delete(msg.recommendationId);
        }
        break;
      }
      case 'createPr': {
        this.pendingPrResolver?.();
        this.pendingPrResolver = undefined;
        break;
      }
    }
  }

  private rejectPendingDecisions(): void {
    for (const [, resolver] of this.pendingDecisions) {
      resolver({ recommendationId: '', decision: 'reject' });
    }
    this.pendingDecisions.clear();
    // Also cancel any pending PR decision
    this.pendingPrResolver = undefined;
  }

  // ── HTML generation ───────────────────────────────────────────────────────

  private getHtml(webview: vscode.Webview): string {
    const distWebview = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    const nonce = generateNonce();

    // Find built assets
    const jsFile  = this.findAsset(distWebview.fsPath, '.js');
    const cssFile = this.findAsset(distWebview.fsPath, '.css');

    const jsUri  = jsFile  ? webview.asWebviewUri(vscode.Uri.joinPath(distWebview, jsFile))  : undefined;
    const cssUri = cssFile ? webview.asWebviewUri(vscode.Uri.joinPath(distWebview, cssFile)) : undefined;

    const csp = [
      `default-src 'none'`,
      `style-src  ${webview.cspSource} 'unsafe-inline'`,
      `script-src ${webview.cspSource} 'nonce-${nonce}'`,
      `img-src    ${webview.cspSource} data:`,
      `font-src   ${webview.cspSource}`,
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>Governance Agent</title>
  ${cssUri ? `<link rel="stylesheet" href="${cssUri}">` : ''}
</head>
<body>
  <div id="root"></div>
  ${jsUri ? `<script nonce="${nonce}" type="module" src="${jsUri}"></script>` : this.getFallbackHtml()}
</body>
</html>`;
  }

  private findAsset(dir: string, ext: string): string | undefined {
    if (!fs.existsSync(dir)) return undefined;
    const files = fs.readdirSync(dir);

    // Prefer assets/ subfolder (Vite hashes assets there)
    const assetsDir = path.join(dir, 'assets');
    if (fs.existsSync(assetsDir)) {
      const assetFiles = fs.readdirSync(assetsDir);
      const found = assetFiles.find(f => f.endsWith(ext) && !f.includes('vendor'));
      if (found) return `assets/${found}`;
    }

    return files.find(f => f.endsWith(ext));
  }

  private getFallbackHtml(): string {
    return `<script nonce="">
      document.getElementById('root').innerHTML =
        '<div style="padding:2rem;color:#f85149;font-family:monospace">' +
        '<h2>Governance Agent</h2>' +
        '<p>Webview assets not found. Run <code>npm run build:all</code> first.</p>' +
        '</div>';
    </script>`;
  }

  private post(msg: ExtensionToWebviewMessage): void {
    this.activeWebview?.postMessage(msg);
  }
}

function generateNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
