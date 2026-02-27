import type { GovernanceTarget, DqRule } from '../types';

const SYSTEM_BASE = `You are a senior data governance AI agent specialising in dbt projects.
You reason carefully and systematically. You ALWAYS return ONLY valid JSON — no markdown fences, no explanation outside the JSON.`;

// ── Parse phase ───────────────────────────────────────────────────────────────

export function parseColumnsPrompt(modelName: string, strippedSql: string): string {
  return `${SYSTEM_BASE}

Extract the output columns of this dbt model.

Model: ${modelName}
SQL (Jinja stripped):
${strippedSql.substring(0, 3000)}

Return exactly:
{"columns":[{"name":"string","alias":"string or null","cte_source":"string or null"}]}`;
}

// ── Planning phase ────────────────────────────────────────────────────────────

export function impactAssessmentPrompt(
  modelName: string,
  sqlContent: string,
  targets: GovernanceTarget[]
): string {
  const targetLines = targets.map(t => {
    const ruleList = t.rules.map(r => `    - ${r.rule_name} [${r.severity}] (${r.rule_type})`).join('\n');
    return `  Attribute: ${t.attribute.name}
  TDE: ${t.tde.tde_path ?? t.tde.tde_name} (${t.tde.metadata['data_type'] ?? 'unknown type'}, nullable=${t.tde.metadata['nullable'] ?? 'unknown'})
  Business Term: "${t.term.term_name}" — ${t.term.description}
  Domain: ${t.term.domain} | Steward: ${t.term.steward}
  DQ Rules at risk:
${ruleList}
  Lineage upstream:  ${t.lineage.upstream.map(u => u.tde_name).join(', ') || 'none'}
  Lineage downstream: ${t.lineage.downstream.map(d => d.tde_name).join(', ') || 'none'}`;
  }).join('\n\n');

  return `${SYSTEM_BASE}

Analyse this dbt model change for governance impact.

## Changed Model: ${modelName}
## SQL:
${sqlContent.substring(0, 4000)}

## Attribute → TDE → Business Term → DQ Rules:
${targetLines}

Assess:
1. Which DQ rules are most at risk given this code change (cite the specific SQL)?
2. Why is each risk introduced?
3. Rank targets by investigation priority (critical first).

Return:
{
  "reasoning": "string — 3-5 sentence analysis",
  "prioritized_targets": [
    {
      "attribute": "string",
      "term": "string",
      "rules": ["rule_name"],
      "risk_explanation": "string — specific to the code change"
    }
  ]
}`;
}

// ── Investigation steps ───────────────────────────────────────────────────────

export function detectBreachPrompt(target: GovernanceTarget, sqlChange: string): string {
  return `${SYSTEM_BASE}

Confirm this governance breach in a dbt model change.

Model: ${target.file.modelName}
Changed SQL snippet:
${sqlChange.substring(0, 2000)}

Attribute: ${target.attribute.name}
TDE: ${target.tde.tde_path} (${target.tde.metadata['data_type']}, nullable=${target.tde.metadata['nullable']})
Business Term: "${target.term.term_name}"
DQ Rule violated: ${target.rules[0]?.rule_name ?? 'unknown'} [${target.rules[0]?.severity ?? 'unknown'}]
Rule description: ${target.rules[0]?.description ?? ''}

Return:
{
  "breached": true,
  "rule_id": "string",
  "rule_name": "string",
  "severity": "low|medium|high|critical",
  "breach_description": "string — specific to this SQL change",
  "affected_attribute": "string",
  "metrics": {
    "value": number,
    "threshold": number,
    "unit": "string"
  }
}`;
}

export function focusSelectionPrompt(target: GovernanceTarget, allTargets: GovernanceTarget[]): string {
  const others = allTargets
    .filter(t => t !== target)
    .map(t => `${t.attribute.name}/${t.term.term_name} [${t.rules[0]?.severity ?? 'unknown'}]`)
    .join(', ');

  return `${SYSTEM_BASE}

Explain why this target is the highest priority to investigate first.

Selected target: ${target.attribute.name} → "${target.term.term_name}" [${target.rules[0]?.severity ?? 'unknown'}]
Other targets: ${others || 'none'}
Domain: ${target.term.domain}
Downstream consumers: ${target.lineage.downstream.map(d => d.tde_name).join(', ') || 'none'}

Return:
{
  "priority_rank": 1,
  "reasoning": "string — why this is selected first",
  "downstream_risk": "string — impact on downstream TDEs"
}`;
}

export function startInvestigationPrompt(target: GovernanceTarget): string {
  return `${SYSTEM_BASE}

Formulate a root-cause investigation strategy for this governance breach.

Attribute: ${target.attribute.name} in model ${target.file.modelName}
TDE: ${target.tde.tde_path}
Business Term: "${target.term.term_name}"
DQ Rule: ${target.rules[0]?.rule_name} — ${target.rules[0]?.description}
SQL context:
${target.file.rawSql.substring(0, 2000)}

Return:
{
  "strategy": "string — investigation approach",
  "root_cause_hypotheses": ["string"],
  "investigation_steps": ["string"]
}`;
}

export function traceLineagePrompt(target: GovernanceTarget): string {
  const upstream = target.lineage.upstream.map(u =>
    `  ${u.tde_type}: ${u.tde_name} (${u.tde_path ?? ''})`
  ).join('\n');
  const downstream = target.lineage.downstream.map(d =>
    `  ${d.tde_type}: ${d.tde_name} (${d.tde_path ?? ''})`
  ).join('\n');

  return `${SYSTEM_BASE}

Analyse the lineage for governance breach propagation.

Breached attribute: ${target.attribute.name} in ${target.file.modelName}
Business Term: "${target.term.term_name}"

Upstream TDEs:
${upstream || '  (none)'}

Downstream TDEs:
${downstream || '  (none)'}

Identify:
1. Which upstream TDE introduces the breach?
2. Which downstream TDEs are impacted?
3. Interface agreements affected?

Return:
{
  "breach_origin": "string — upstream TDE name or 'this model'",
  "impacted_downstream": ["string — TDE names"],
  "interface_agreements_at_risk": ["string"],
  "lineage_summary": "string"
}`;
}

export function assessRisksPrompt(target: GovernanceTarget): string {
  const rules = target.rules.map(r =>
    `  [${r.severity}] ${r.rule_name}: ${r.description}`
  ).join('\n');

  return `${SYSTEM_BASE}

Assess all technical governance risks for this breach.

Attribute: ${target.attribute.name} | TDE: ${target.tde.tde_path}
Business Term: "${target.term.term_name}" (domain: ${target.term.domain})
All DQ rules on this term:
${rules}

SQL context:
${target.file.rawSql.substring(0, 2000)}

Return:
{
  "risks": [
    {
      "risk_id": "string",
      "description": "string",
      "severity": "low|medium|high|critical",
      "category": "missing_constraint|policy_gap|pipeline_failure|pii_exposure|downstream_impact"
    }
  ],
  "overall_risk_score": number,
  "primary_risk_category": "string"
}`;
}

export function createRecommendationPrompt(target: GovernanceTarget): string {
  return `${SYSTEM_BASE}

Prescribe specific, actionable dbt code changes to remediate this governance breach.

Model: ${target.file.modelName}
File path: ${target.file.filePath}
Attribute: ${target.attribute.name} | TDE: ${target.tde.tde_path}
Business Term: "${target.term.term_name}"
Primary DQ rule violated: ${target.rules[0]?.rule_name} [${target.rules[0]?.severity}]
Rule description: ${target.rules[0]?.description}
SQL:
${target.file.rawSql.substring(0, 3000)}

Provide actionable recommendations including exact file changes.

Return:
{
  "actions": ["string — human-readable step"],
  "file_changes": [
    {
      "file": "string — relative path",
      "change_type": "sql_guard|schema_test|config_change|new_file",
      "description": "string — what this change does",
      "patch": "string — exact SQL/YAML snippet to add or replace"
    }
  ],
  "confidence_score": number,
  "estimated_impact": number,
  "pr_title": "fix(governance): string",
  "pr_description": "string — markdown body explaining the breach and fix",
  "recommendation_id": "string — unique id for this recommendation"
}`;
}

export function measureOutcomePrompt(
  target: GovernanceTarget,
  prUrl: string,
  branch: string
): string {
  return `${SYSTEM_BASE}

Estimate the governance score improvement if these recommendations are implemented.

Model: ${target.file.modelName}
Attribute: ${target.attribute.name}
Business Term: "${target.term.term_name}"
DQ Rule: ${target.rules[0]?.rule_name} [${target.rules[0]?.severity}]
Fix branch: ${branch}
PR: ${prUrl || '(pending)'}

Return:
{
  "score_before": number,
  "score_after": number,
  "improvement_pct": number,
  "breach_resolved": true,
  "rationale": "string"
}`;
}

export function updateLearningPrompt(
  target: GovernanceTarget,
  recommendation: Record<string, unknown>
): string {
  return `${SYSTEM_BASE}

Capture the governance pattern learned from this investigation.

Model: ${target.file.modelName}
Breach: ${target.rules[0]?.rule_name} on "${target.term.term_name}"
Fix applied: ${JSON.stringify(recommendation['actions'] ?? [])}
Confidence score: ${recommendation['confidence_score'] ?? 0}

Return:
{
  "pattern": "string — snake_case pattern key, e.g. cte_null_propagation_breach",
  "reinforcement": "string — what this investigation reinforces",
  "confidence_delta": number,
  "new_confidence": number,
  "generalisation": "string — how this applies to future investigations"
}`;
}

// ── Utility ───────────────────────────────────────────────────────────────────

export function formatDqRules(rules: DqRule[]): string {
  return rules.map(r => `[${r.severity.toUpperCase()}] ${r.rule_name}: ${r.description}`).join('\n');
}
