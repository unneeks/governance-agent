import * as vscode from 'vscode';
import type { GovernanceDB } from '../db';
import type { InvestigationPlan, GovernanceTarget, RecommendationDecision, ApprovedChange } from '../types';
import {
  detectBreachPrompt,
  focusSelectionPrompt,
  startInvestigationPrompt,
  traceLineagePrompt,
  assessRisksPrompt,
  createRecommendationPrompt,
  measureOutcomePrompt,
  updateLearningPrompt,
} from './prompts';
import { callLlmJson } from './llmHelper';
import { logger } from '../logger';

interface RecommendationResult {
  actions: string[];
  file_changes: Array<{ file: string; change_type: string; description: string; patch: string }>;
  confidence_score: number;
  estimated_impact: number;
  pr_title: string;
  pr_description: string;
  recommendation_id: string;
}

export class Investigator {
  constructor(
    private readonly db: GovernanceDB,
    private readonly copilotFamily: string,
    private readonly onProgress: (msg: string) => void,
    private readonly onStreamChunk: (invId: string, step: string, chunk: string) => void,
    private readonly onDataRefresh: () => void,
    private readonly awaitDecision: (recommendationId: string, investigationId: string) => Promise<RecommendationDecision>
  ) {}

  /**
   * Run all investigation cycles for the plan.
   * Returns the list of approved changes (no PR is created here).
   */
  async investigate(
    plan: InvestigationPlan,
    token: vscode.CancellationToken
  ): Promise<ApprovedChange[]> {
    const approved: ApprovedChange[] = [];

    for (const [idx, target] of plan.targets.entries()) {
      if (token.isCancellationRequested) break;

      const invId = `inv_${target.file.modelName}_${target.attribute.name}_${Date.now()}`;
      logger.info(`Investigating target ${idx + 1}/${plan.targets.length}: ${target.attribute.name} → "${target.term.term_name}"`);
      this.onProgress(`Investigating [${idx + 1}/${plan.targets.length}]: ${target.attribute.name}`);

      const change = await this.runInvestigationCycle(target, invId, plan, token);
      if (change) {
        approved.push(change);
      }

      if (token.isCancellationRequested) break;
    }

    return approved;
  }

  /**
   * Steps 7-8: run after the global PR has been created.
   * Called by the orchestrator once per approved change with the final PR URL.
   */
  async runPostPrSteps(
    change: ApprovedChange,
    prUrl: string,
    branch: string,
    token: vscode.CancellationToken
  ): Promise<void> {
    const { target, invId, entityId, entityName, entityType, recId } = change;
    const ctx = { investigation_id: invId };

    // Write changes_applied event now that we have the real PR URL
    this.db.writeEvent({
      event_type:  'changes_applied',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, recommendation_id: recId, branch, pr_url: prUrl, files_changed: change.fileChanges.map(f => f.file) },
      metrics: {},
      explanation: `Branch: ${branch} | PR: ${prUrl}`,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return;

    // ── STEP 7: outcome_measured ──────────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Measuring outcome…`);
    const outcomeResult = await this.llmCall<{
      score_before: number;
      score_after: number;
      improvement_pct: number;
      breach_resolved: boolean;
      rationale: string;
    }>(measureOutcomePrompt(target, prUrl, branch), invId, 'outcome_measured', token);

    this.db.writeEvent({
      event_type:  'outcome_measured',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, recommendation_id: recId, pr_url: prUrl },
      metrics: {
        score_before:    outcomeResult.score_before,
        score_after:     outcomeResult.score_after,
        improvement_pct: outcomeResult.improvement_pct,
        breach_resolved: outcomeResult.breach_resolved,
      },
      explanation: outcomeResult.rationale,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return;

    // ── STEP 8: learning_updated ──────────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Updating learning…`);
    const learnResult = await this.llmCall<{
      pattern: string;
      reinforcement: string;
      confidence_delta: number;
      new_confidence: number;
      generalisation: string;
    }>(updateLearningPrompt(target, { pr_title: change.prTitle, pr_description: change.prDescription, actions: [] } as unknown as Record<string, unknown>), invId, 'learning_updated', token);

    this.db.writeEvent({
      event_type:  'learning_updated',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, recommendation_id: recId, pattern: learnResult.pattern, reinforcement: learnResult.reinforcement },
      metrics: { confidence_delta: learnResult.confidence_delta, new_confidence: learnResult.new_confidence },
      explanation: learnResult.generalisation,
    });
    this.onDataRefresh();
  }

  // ── Private ───────────────────────────────────────────────────────────────

  /**
   * Steps 1-6: detect breach → recommendation.
   * Returns an ApprovedChange if the user approved, or null if rejected / cancelled.
   */
  private async runInvestigationCycle(
    target: GovernanceTarget,
    invId: string,
    plan: InvestigationPlan,
    token: vscode.CancellationToken
  ): Promise<ApprovedChange | null> {
    const entityId   = `${target.file.modelName}__${target.attribute.name}`;
    const entityName = `${target.file.modelName} / ${target.attribute.name}`;
    const entityType = target.tde.tde_type;

    const ctx = { investigation_id: invId };

    // ── STEP 1: rule_breached ──────────────────────────────────────────────
    if (token.isCancellationRequested) return null;
    this.onProgress(`[${target.attribute.name}] Detecting breach…`);
    const breachResult = await this.llmCall<{
      breach_description: string;
      severity: string;
      rule_id: string;
      rule_name: string;
      metrics: Record<string, unknown>;
    }>(detectBreachPrompt(target, target.file.rawSql), invId, 'rule_breached', token);

    this.db.writeEvent({
      event_type:  'rule_breached',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, rule_id: breachResult.rule_id, rule_name: breachResult.rule_name, severity: breachResult.severity, term: target.term.term_name },
      metrics:     breachResult.metrics ?? {},
      explanation: breachResult.breach_description,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── STEP 2: focus_selected ─────────────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Selecting focus…`);
    const focusResult = await this.llmCall<{
      reasoning: string;
      downstream_risk: string;
    }>(focusSelectionPrompt(target, plan.targets), invId, 'focus_selected', token);

    this.db.writeEvent({
      event_type:  'focus_selected',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, downstream_risk: focusResult.downstream_risk },
      metrics: {},
      explanation: focusResult.reasoning,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── STEP 3: investigation_started ─────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Starting investigation…`);
    const startResult = await this.llmCall<{
      strategy: string;
      root_cause_hypotheses: string[];
      investigation_steps: string[];
    }>(startInvestigationPrompt(target), invId, 'investigation_started', token);

    this.db.writeEvent({
      event_type:  'investigation_started',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, hypotheses: startResult.root_cause_hypotheses, steps: startResult.investigation_steps },
      metrics: {},
      explanation: startResult.strategy,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── STEP 4: lineage_traced ─────────────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Tracing lineage…`);
    const lineageResult = await this.llmCall<{
      breach_origin: string;
      impacted_downstream: string[];
      interface_agreements_at_risk: string[];
      lineage_summary: string;
    }>(traceLineagePrompt(target), invId, 'lineage_traced', token);

    this.db.writeEvent({
      event_type:  'lineage_traced',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: {
        ...ctx,
        breach_origin:   lineageResult.breach_origin,
        downstream:      lineageResult.impacted_downstream,
        agreements:      lineageResult.interface_agreements_at_risk,
        upstream_tdes:   target.lineage.upstream.map(u => ({ name: u.tde_name, type: u.tde_type, path: u.tde_path })),
        downstream_tdes: target.lineage.downstream.map(d => ({ name: d.tde_name, type: d.tde_type, path: d.tde_path })),
      },
      metrics: {},
      explanation: lineageResult.lineage_summary,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── STEP 5: risk_assessed ──────────────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Assessing risks…`);
    const riskResult = await this.llmCall<{
      risks: Array<{ risk_id: string; description: string; severity: string; category: string }>;
      overall_risk_score: number;
      primary_risk_category: string;
    }>(assessRisksPrompt(target), invId, 'risk_assessed', token);

    this.db.writeEvent({
      event_type:  'risk_assessed',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: { ...ctx, risks: riskResult.risks, primary_category: riskResult.primary_risk_category },
      metrics: { risk_score: riskResult.overall_risk_score },
      explanation: `${riskResult.risks.length} risk(s) identified. Primary: ${riskResult.primary_risk_category}`,
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── STEP 6: recommendation_created ────────────────────────────────────
    this.onProgress(`[${target.attribute.name}] Creating recommendation…`);
    const recResult = await this.llmCall<RecommendationResult>(
      createRecommendationPrompt(target), invId, 'recommendation_created', token
    );

    const recId = recResult.recommendation_id || `rec_${entityId}_${Date.now()}`;
    this.db.writeEvent({
      event_type:  'recommendation_created',
      entity_type: entityType,
      entity_id:   entityId,
      entity_name: entityName,
      context: {
        ...ctx,
        recommendation_id: recId,
        actions:        recResult.actions,
        file_changes:   recResult.file_changes,
        pr_title:       recResult.pr_title,
        pr_description: recResult.pr_description,
      },
      metrics: { confidence_score: recResult.confidence_score, estimated_impact: recResult.estimated_impact },
      explanation: recResult.actions.join('; '),
    });
    this.onDataRefresh();
    if (token.isCancellationRequested) return null;

    // ── PAUSE: Human-in-the-loop per-recommendation decision ──────────────
    this.onProgress(`[${target.attribute.name}] Awaiting your decision on recommendation…`);
    let decision: RecommendationDecision;
    try {
      decision = await this.awaitDecision(recId, invId);
    } catch {
      logger.info(`Decision cancelled for ${recId}`);
      return null;
    }

    if (decision.decision === 'reject') {
      logger.info(`Recommendation rejected: ${recId} — ${decision.notes ?? 'no notes'}`);
      this.db.writeEvent({
        event_type:  'focus_selected',
        entity_type: entityType,
        entity_id:   entityId,
        entity_name: entityName,
        context: { ...ctx, recommendation_id: recId, rejected: true, notes: decision.notes ?? '' },
        metrics: {},
        explanation: `Recommendation rejected. Notes: ${decision.notes ?? 'none'}`,
      });
      this.onDataRefresh();
      return null;
    }

    // Approved — return the change details for batch PR creation
    return {
      target,
      invId,
      entityId,
      entityName,
      entityType,
      recId,
      fileChanges: recResult.file_changes as ApprovedChange['fileChanges'],
      prTitle:       recResult.pr_title,
      prDescription: recResult.pr_description,
    };
  }

  private async llmCall<T>(
    prompt: string,
    invId: string,
    step: string,
    token: vscode.CancellationToken
  ): Promise<T> {
    return callLlmJson<T>(
      prompt,
      this.copilotFamily,
      token,
      chunk => this.onStreamChunk(invId, step, chunk)
    );
  }
}
