// ─────────────────────────────────────────────────────────────────────────────
// dbt Domain
// ─────────────────────────────────────────────────────────────────────────────

export interface DbtAttribute {
  name: string;
  alias?: string;
  cteSource?: string;
  jinjaVar?: string;
}

export interface DbtRef {
  type: 'ref' | 'source';
  model: string;
  source?: string; // only for source() calls
}

export interface DbtConfig {
  materialized: string;
  unique_key?: string;
  tags: string[];
  meta: Record<string, unknown>;
}

export interface ParsedDbtFile {
  filePath: string;
  modelName: string;
  attributes: DbtAttribute[];
  refs: DbtRef[];
  vars: string[];
  ctes: string[];
  config: DbtConfig;
  rawSql: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// TDE — Technical Data Element (base class for all technical objects)
// ─────────────────────────────────────────────────────────────────────────────

export type TdeType =
  | 'table'
  | 'column'
  | 'database'
  | 'stored_procedure'
  | 'sql'
  | 'dbt_file'
  | 'interface_agreement';

export interface Tde {
  tde_id: string;
  tde_type: TdeType;
  tde_name: string;
  tde_path?: string; // file path (dbt_file) or schema.table.column (column/table)
  description: string;
  metadata: Record<string, unknown>; // data_type, nullable, schema, materialized, etc.
}

// ─────────────────────────────────────────────────────────────────────────────
// DQ Rule — lives on Business Term, not on TDE
// ─────────────────────────────────────────────────────────────────────────────

export type DqRuleType =
  | 'completeness'
  | 'uniqueness'
  | 'freshness'
  | 'accuracy'
  | 'consistency'
  | 'pii_masking'
  | 'referential_integrity';

export interface DqRule {
  rule_id: string;
  rule_name: string;
  rule_type: DqRuleType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  threshold?: number;
  description: string;
  sql_expression?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Business Term — linked to TDEs; carries DQ Rules directly
// ─────────────────────────────────────────────────────────────────────────────

export interface BusinessTerm {
  term_id: string;
  term_name: string;
  description: string;
  domain: string;
  owner: string;
  steward: string;
  linked_tdes: string[]; // tde_ids
  dq_rules: DqRule[];    // DQ rules are on the term, not on the TDE
}

// ─────────────────────────────────────────────────────────────────────────────
// Lineage API result
// ─────────────────────────────────────────────────────────────────────────────

export interface LineageResult {
  tde_id: string;
  upstream: Tde[];
  downstream: Tde[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent Planning
// ─────────────────────────────────────────────────────────────────────────────

export interface GovernanceTarget {
  file: ParsedDbtFile;
  attribute: DbtAttribute;
  tde: Tde;
  term: BusinessTerm;
  rules: DqRule[];
  lineage: LineageResult;
}

export interface InvestigationPlan {
  file_path: string;
  model_name: string;
  targets: GovernanceTarget[];
  reasoning: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// SQLite Event Log
// ─────────────────────────────────────────────────────────────────────────────

export type EventType =
  | 'rule_breached'
  | 'focus_selected'
  | 'investigation_started'
  | 'lineage_traced'
  | 'risk_assessed'
  | 'recommendation_created'
  | 'changes_applied'
  | 'outcome_measured'
  | 'learning_updated';

export interface EventLog {
  event_id: number;
  timestamp: string;
  event_type: EventType;
  entity_type: string;
  entity_id: string;
  entity_name: string;
  context: Record<string, unknown>;
  metrics: Record<string, unknown>;
  explanation: string;
}

export type InvestigationStatus = 'monitoring' | 'active' | 'pending' | 'resolved' | 'completed';

export interface Investigation {
  investigation_id: string;
  entity_id: string;
  entity_name: string;
  entity_type: string;
  started_at: string;
  ended_at: string;
  status: InvestigationStatus;
  events: EventLog[];
}

export type EntityStatus = 'stable' | 'breached' | 'investigating' | 'pending' | 'declining';

export interface LatestEntityState {
  entity_id: string;
  entity_name: string;
  entity_type: string;
  status: EntityStatus;
  last_event_type: string | null;
  last_updated: string;
  severity: string | null;
  current_score: number | null;
}

export interface Outcome {
  measured_at: string;
  score_before: number;
  score_after: number;
  improvement_pct: number;
  breach_resolved: boolean;
}

export interface LearningRecord {
  pattern: string;
  reinforcement: string;
  confidence_delta: number;
  new_confidence: number;
  explanation: string;
}

export interface LearningSummary {
  recommendation_id: string;
  entity_name: string;
  entity_id: string;
  explanation: string;
  created_at: string;
  confidence: number;
  estimated_impact: number;
  outcomes: Outcome[];
  learning: LearningRecord | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Webview Message Protocol
// ─────────────────────────────────────────────────────────────────────────────

export interface DataRefreshPayload {
  investigations: Investigation[];
  latestState: LatestEntityState[];
  learning: LearningSummary[];
}

// Accumulated approved recommendation passed from investigator → orchestrator → gitOps
export interface ApprovedChange {
  target: GovernanceTarget;
  invId: string;
  entityId: string;
  entityName: string;
  entityType: string;
  recId: string;
  fileChanges: Array<{ file: string; change_type: string; description: string; patch: string }>;
  prTitle: string;
  prDescription: string;
}

export type ExtensionToWebviewMessage =
  | { type: 'dataRefresh'; payload: DataRefreshPayload }
  | { type: 'agentProgress'; message: string; phase: 'planning' | 'investigating' | 'done' }
  | { type: 'streamChunk'; investigationId: string; step: EventType; chunk: string }
  | { type: 'awaitDecision'; recommendationId: string; investigationId: string }
  | { type: 'showPrButton'; changeCount: number; summary: string[] }
  | { type: 'prCreated'; prUrl: string }
  | { type: 'agentError'; message: string }
  | { type: 'agentCancelled' };

export type WebviewToExtensionMessage =
  | { type: 'ready' }
  | { type: 'requestData' }
  | { type: 'run' }
  | { type: 'cancel' }
  | { type: 'recommendationDecision'; recommendationId: string; decision: 'approve' | 'reject'; notes?: string }
  | { type: 'createPr' };

export interface RecommendationDecision {
  recommendationId: string;
  decision: 'approve' | 'reject';
  notes?: string;
}
