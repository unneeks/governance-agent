import * as vscode from 'vscode';
import * as path from 'path';
import type { GovernanceDB } from '../db';
import type { IGovernanceApi } from '../api/interfaces';
import type { WebviewManager } from '../panel';
import type { ApprovedChange } from '../types';
import { DbtParser } from '../dbt/parser';
import { DbtChangeDetector } from '../dbt/changeDetector';
import { Planner } from './planner';
import { Investigator } from './investigator';
import { GitOps } from './gitOps';
import { logger } from '../logger';

export class AgentOrchestrator {
  private cts: vscode.CancellationTokenSource | undefined;

  constructor(
    private readonly db: GovernanceDB,
    private readonly api: IGovernanceApi,
    private readonly panel: WebviewManager,
    private readonly projectRoot: string,
    private readonly copilotFamily: string
  ) {}

  async run(): Promise<void> {
    if (this.cts) {
      vscode.window.showWarningMessage('Governance Agent is already running. Cancel it first.');
      return;
    }

    this.cts = new vscode.CancellationTokenSource();
    const token = this.cts.token;

    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Governance Agent',
          cancellable: true,
        },
        async (progress, progressToken) => {
          progressToken.onCancellationRequested(() => this.cts?.cancel());
          const merged = token;

          // ── 1. Find changed files ────────────────────────────────────────
          progress.report({ message: 'Detecting changed dbt files…' });
          const detector = new DbtChangeDetector(this.projectRoot);
          const changedFiles = await detector.getChangedFiles();

          if (changedFiles.length === 0) {
            vscode.window.showInformationMessage('Governance Agent: No changed dbt files detected.');
            return;
          }

          logger.info(`Found ${changedFiles.length} changed file(s): ${changedFiles.map(f => path.basename(f)).join(', ')}`);
          this.panel.postProgress(`Found ${changedFiles.length} changed file(s)`, 'planning');

          const parser     = new DbtParser(this.copilotFamily);
          const gitOps     = new GitOps(this.projectRoot);

          const planner = new Planner(
            this.api,
            this.copilotFamily,
            msg => {
              progress.report({ message: msg });
              this.panel.postProgress(msg, 'planning');
            },
            chunk => this.panel.postStreamChunk('planning', 'focus_selected', chunk)
          );

          // GitOps is no longer injected into Investigator — orchestrator owns it
          const investigator = new Investigator(
            this.db,
            this.copilotFamily,
            msg => {
              progress.report({ message: msg });
              this.panel.postProgress(msg, 'investigating');
            },
            (invId, step, chunk) => this.panel.postStreamChunk(invId, step, chunk),
            () => this.panel.postDataRefresh(),
            (recId, invId) => this.panel.awaitDecision(recId, invId)
          );

          const increment = 80 / changedFiles.length; // reserve 20% for post-PR steps

          // ── 2. Process each changed file — collect all approved changes ──
          const allApproved: ApprovedChange[] = [];

          for (const [i, filePath] of changedFiles.entries()) {
            if (merged.isCancellationRequested) break;

            const fileName = path.basename(filePath);

            progress.report({ message: `Parsing: ${fileName} (${i + 1}/${changedFiles.length})`, increment: increment * 0.2 });
            let parsedFile;
            try {
              parsedFile = await parser.parseFile(filePath);
            } catch (err) {
              logger.error(`Failed to parse ${fileName}`, err);
              continue;
            }

            progress.report({ message: `Planning: ${fileName}`, increment: increment * 0.1 });
            this.panel.postProgress(`Planning governance impact: ${fileName}`, 'planning');
            let plan;
            try {
              plan = await planner.plan(parsedFile, merged);
            } catch (err) {
              logger.error(`Planning failed for ${fileName}`, err);
              continue;
            }

            this.panel.postDataRefresh();
            logger.info(`Plan for ${fileName}: ${plan.targets.length} target(s)`);

            if (plan.targets.length === 0) {
              progress.report({ message: `No governance targets in ${fileName}`, increment: increment * 0.7 });
              continue;
            }

            progress.report({ message: `Investigating: ${fileName}`, increment: increment * 0.7 });
            this.panel.postProgress(`Investigating: ${fileName}`, 'investigating');

            let approved: ApprovedChange[] = [];
            try {
              approved = await investigator.investigate(plan, merged);
            } catch (err) {
              logger.error(`Investigation failed for ${fileName}`, err);
            }

            allApproved.push(...approved);
            this.panel.postDataRefresh();
          }

          // ── 3. Global PR button — one PR for all approved changes ────────
          if (allApproved.length === 0 || merged.isCancellationRequested) {
            this.panel.postProgress('Investigation complete. No approved changes.', 'done');
            this.panel.postDataRefresh();
            return;
          }

          progress.report({ message: `${allApproved.length} change(s) approved — waiting for PR confirmation…` });
          this.panel.postProgress(`${allApproved.length} change(s) ready for commit`, 'done');

          // Show the global PR button in the webview and wait for user click
          try {
            await this.panel.awaitPrDecision(
              allApproved.length,
              allApproved.map(a => a.prTitle)
            );
          } catch (err) {
            logger.info('PR creation cancelled by user');
            this.panel.postDataRefresh();
            return;
          }

          // ── 4. Create single batch PR ────────────────────────────────────
          progress.report({ message: 'Creating branch and PR…' });
          this.panel.postProgress('Creating batch PR…', 'investigating');

          let gitResult = { branch: '', pr_url: '', files_changed: [] as string[], commit_sha: '' };
          try {
            gitResult = await gitOps.applyBatchChangesAndCreatePR({
              changes: allApproved.map(a => ({
                fileChanges: a.fileChanges as { file: string; change_type: 'sql_guard' | 'schema_test' | 'config_change' | 'new_file'; description: string; patch: string }[],
                prTitle:     a.prTitle,
              })),
              batchPrTitle:       `Governance: ${allApproved.length} fix(es) applied`,
              batchPrDescription: allApproved
                .map(a => `### ${a.prTitle}\n${a.prDescription}`)
                .join('\n\n---\n\n'),
              branchSuffix: String(Date.now()),
            });
          } catch (err) {
            logger.error('Batch git operations failed', err);
            vscode.window.showErrorMessage(`Governance Agent: PR creation failed — ${String(err)}`);
            this.panel.postDataRefresh();
            return;
          }

          // Notify the webview that PR is created
          this.panel.postPrCreated(gitResult.pr_url);
          logger.info(`Batch PR created: ${gitResult.pr_url} | Branch: ${gitResult.branch}`);

          // ── 5. Steps 7-8 for each approved change ────────────────────────
          progress.report({ message: 'Measuring outcomes and updating learning…', increment: 20 });
          for (const approved of allApproved) {
            if (merged.isCancellationRequested) break;
            try {
              await investigator.runPostPrSteps(approved, gitResult.pr_url, gitResult.branch, merged);
            } catch (err) {
              logger.error(`Post-PR steps failed for ${approved.entityName}`, err);
            }
          }

          this.panel.postProgress('Done', 'done');
          this.panel.postDataRefresh();
        }
      );
    } finally {
      this.cts.dispose();
      this.cts = undefined;
    }
  }

  cancel(): void {
    if (this.cts) {
      this.cts.cancel();
      logger.info('Agent cancelled by user');
    } else {
      vscode.window.showInformationMessage('No agent run is in progress.');
    }
  }
}
