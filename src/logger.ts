import * as vscode from 'vscode';

let channel: vscode.OutputChannel | undefined;

export function initLogger(context: vscode.ExtensionContext): void {
  channel = vscode.window.createOutputChannel('Governance Agent');
  context.subscriptions.push(channel);
}

export const logger = {
  info(msg: string): void {
    channel?.appendLine(`[INFO]  ${timestamp()} ${msg}`);
  },
  warn(msg: string): void {
    channel?.appendLine(`[WARN]  ${timestamp()} ${msg}`);
  },
  error(msg: string, err?: unknown): void {
    const detail = err instanceof Error ? ` — ${err.message}` : err ? ` — ${String(err)}` : '';
    channel?.appendLine(`[ERROR] ${timestamp()} ${msg}${detail}`);
  },
  debug(msg: string): void {
    channel?.appendLine(`[DEBUG] ${timestamp()} ${msg}`);
  },
  show(): void {
    channel?.show(true);
  },
};

function timestamp(): string {
  return new Date().toISOString().replace('T', ' ').substring(0, 23);
}
