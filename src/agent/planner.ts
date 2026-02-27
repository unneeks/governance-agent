import * as vscode from 'vscode';
import type { IGovernanceApi } from '../api/interfaces';
import type {
  ParsedDbtFile,
  GovernanceTarget,
  InvestigationPlan,
} from '../types';
import { impactAssessmentPrompt } from './prompts';
import { logger } from '../logger';
import { callLlmJson, callLlmStream } from './llmHelper';

interface PrioritizedTarget {
  attribute: string;
  term: string;
  rules: string[];
  risk_explanation: string;
}

export class Planner {
  constructor(
    private readonly api: IGovernanceApi,
    private readonly copilotFamily: string,
    private readonly onProgress: (msg: string) => void,
    private readonly onChunk: (chunk: string) => void
  ) {}

  async plan(
    parsedFile: ParsedDbtFile,
    token: vscode.CancellationToken
  ): Promise<InvestigationPlan> {
    logger.info(`Planning: ${parsedFile.modelName} (${parsedFile.attributes.length} attributes)`);

    // ── Step A: Enrich each attribute via APIs ────────────────────────────
    const enriched: GovernanceTarget[] = [];

    for (const attr of parsedFile.attributes) {
      if (token.isCancellationRequested) break;

      this.onProgress(`Resolving TDE for attribute: ${attr.name}`);

      const tde = await this.api.getTde(attr.name, parsedFile.modelName);
      if (!tde) {
        logger.debug(`No TDE found for attribute: ${attr.name}`);
        continue;
      }

      const terms = await this.api.getBusinessTermsForTde(tde.tde_id);
      if (terms.length === 0) {
        logger.debug(`No business terms for TDE: ${tde.tde_id}`);
        continue;
      }

      const lineage = await this.api.getLineage(tde.tde_id);

      for (const term of terms) {
        if (term.dq_rules.length === 0) continue;
        enriched.push({
          file: parsedFile,
          attribute: attr,
          tde,
          term,
          rules: term.dq_rules,
          lineage,
        });
      }
    }

    if (enriched.length === 0) {
      logger.warn(`No governable targets found in ${parsedFile.modelName}`);
      return {
        file_path:  parsedFile.filePath,
        model_name: parsedFile.modelName,
        targets:    [],
        reasoning:  'No attributes could be mapped to Business Terms with DQ Rules.',
      };
    }

    if (token.isCancellationRequested) {
      return { file_path: parsedFile.filePath, model_name: parsedFile.modelName, targets: enriched, reasoning: 'Cancelled during planning.' };
    }

    // ── Step B: LLM impact assessment (streaming) ─────────────────────────
    this.onProgress(`LLM impact assessment for ${parsedFile.modelName}…`);
    logger.info(`LLM impact assessment: ${enriched.length} targets`);

    const prompt = impactAssessmentPrompt(parsedFile.modelName, parsedFile.rawSql, enriched);

    let assessmentJson: { reasoning: string; prioritized_targets: PrioritizedTarget[] };
    try {
      assessmentJson = await callLlmJson<typeof assessmentJson>(
        prompt,
        this.copilotFamily,
        token,
        this.onChunk
      );
    } catch (err) {
      logger.warn(`LLM impact assessment failed: ${String(err)} — using unsorted targets`);
      return {
        file_path:  parsedFile.filePath,
        model_name: parsedFile.modelName,
        targets:    sortBySeverity(enriched),
        reasoning:  'LLM assessment unavailable — targets sorted by DQ rule severity.',
      };
    }

    // ── Step C: Sort targets by LLM priority ─────────────────────────────
    const priorityMap = new Map<string, number>();
    assessmentJson.prioritized_targets.forEach((pt, idx) => {
      priorityMap.set(pt.attribute, idx);
    });

    const sorted = [...enriched].sort((a, b) => {
      const ai = priorityMap.get(a.attribute.name) ?? 999;
      const bi = priorityMap.get(b.attribute.name) ?? 999;
      return ai - bi;
    });

    return {
      file_path:  parsedFile.filePath,
      model_name: parsedFile.modelName,
      targets:    sorted,
      reasoning:  assessmentJson.reasoning,
    };
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function sortBySeverity(targets: GovernanceTarget[]): GovernanceTarget[] {
  return [...targets].sort((a, b) => {
    const as = SEVERITY_ORDER[a.rules[0]?.severity ?? 'low'] ?? 3;
    const bs = SEVERITY_ORDER[b.rules[0]?.severity ?? 'low'] ?? 3;
    return as - bs;
  });
}
