// Load better-sqlite3 dynamically so a native-addon ABI mismatch
// does NOT crash the extension during activation.  If it fails, all
// methods fall back to a plain in-memory array (data is lost on reload
// but the extension remains fully functional).
/* eslint-disable @typescript-eslint/no-var-requires */
type SqliteDatabase = import('better-sqlite3').Database;
let BetterSqlite3: (typeof import('better-sqlite3'))['default'] | undefined;
try {
  BetterSqlite3 = require('better-sqlite3');
} catch {
  // Native addon not built for this Electron version — using in-memory fallback
}

import * as fs from 'fs';
import * as path from 'path';
import { logger } from './logger';
import type {
  EventLog,
  EventType,
  Investigation,
  InvestigationStatus,
  LatestEntityState,
  EntityStatus,
  LearningSummary,
  Outcome,
  LearningRecord,
} from './types';

export class GovernanceDB {
  private db: SqliteDatabase | null = null;
  private memoryEvents: EventLog[] = [];
  private nextMemId = 1;

  constructor(dbPath: string) {
    if (!BetterSqlite3) {
      logger.warn('better-sqlite3 unavailable — using in-memory event store (data will not persist)');
      return;
    }
    try {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      this.db = new BetterSqlite3(dbPath);
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('foreign_keys = ON');
      this.initSchema();
      logger.info(`SQLite database opened: ${dbPath}`);
    } catch (err) {
      logger.error(`Failed to open SQLite database at ${dbPath}: ${err}. Falling back to in-memory store.`);
      this.db = null;
    }
  }

  // ── Schema ────────────────────────────────────────────────────────────────

  private initSchema(): void {
    this.db!.exec(`
      CREATE TABLE IF NOT EXISTS EVENT_LOG (
        event_id    INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp   TEXT    NOT NULL,
        event_type  TEXT    NOT NULL,
        entity_type TEXT    NOT NULL,
        entity_id   TEXT    NOT NULL,
        entity_name TEXT    NOT NULL,
        context     TEXT    NOT NULL DEFAULT '{}',
        metrics     TEXT    NOT NULL DEFAULT '{}',
        explanation TEXT    NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_event_ts     ON EVENT_LOG(timestamp ASC);
      CREATE INDEX IF NOT EXISTS idx_event_entity ON EVENT_LOG(entity_id);
      CREATE INDEX IF NOT EXISTS idx_event_type   ON EVENT_LOG(event_type);
    `);
  }

  // ── Write ─────────────────────────────────────────────────────────────────

  writeEvent(params: {
    event_type: EventType;
    entity_type: string;
    entity_id: string;
    entity_name: string;
    context?: Record<string, unknown>;
    metrics?: Record<string, unknown>;
    explanation?: string;
  }): number {
    const ts = new Date().toISOString();

    if (this.db) {
      const result = this.db.prepare(`
        INSERT INTO EVENT_LOG
          (timestamp, event_type, entity_type, entity_id, entity_name, context, metrics, explanation)
        VALUES
          (@timestamp, @event_type, @entity_type, @entity_id, @entity_name, @context, @metrics, @explanation)
      `).run({
        timestamp:   ts,
        event_type:  params.event_type,
        entity_type: params.entity_type,
        entity_id:   params.entity_id,
        entity_name: params.entity_name,
        context:     JSON.stringify(params.context ?? {}),
        metrics:     JSON.stringify(params.metrics ?? {}),
        explanation: params.explanation ?? '',
      });
      return result.lastInsertRowid as number;
    }

    // In-memory fallback
    const id = this.nextMemId++;
    this.memoryEvents.push({
      event_id:    id,
      timestamp:   ts,
      event_type:  params.event_type,
      entity_type: params.entity_type,
      entity_id:   params.entity_id,
      entity_name: params.entity_name,
      context:     params.context ?? {},
      metrics:     params.metrics ?? {},
      explanation: params.explanation ?? '',
    });
    return id;
  }

  clearAllEvents(): void {
    if (this.db) {
      this.db.exec('DELETE FROM EVENT_LOG');
    } else {
      this.memoryEvents = [];
      this.nextMemId = 1;
    }
  }

  close(): void {
    this.db?.close();
  }

  // ── Read helpers ──────────────────────────────────────────────────────────

  private parseRow(row: Record<string, unknown>): EventLog {
    return {
      event_id:    row['event_id'] as number,
      timestamp:   row['timestamp'] as string,
      event_type:  row['event_type'] as EventType,
      entity_type: row['entity_type'] as string,
      entity_id:   row['entity_id'] as string,
      entity_name: row['entity_name'] as string,
      context:     safeJson(row['context'] as string),
      metrics:     safeJson(row['metrics'] as string),
      explanation: (row['explanation'] as string) ?? '',
    };
  }

  // ── GET /events ───────────────────────────────────────────────────────────

  getAllEvents(): EventLog[] {
    if (this.db) {
      const rows = this.db.prepare(
        'SELECT * FROM EVENT_LOG ORDER BY timestamp ASC, event_id ASC'
      ).all() as Record<string, unknown>[];
      return rows.map(r => this.parseRow(r));
    }
    return [...this.memoryEvents].sort((a, b) =>
      a.timestamp.localeCompare(b.timestamp) || a.event_id - b.event_id
    );
  }

  // ── GET /investigations ───────────────────────────────────────────────────

  getInvestigations(): Investigation[] {
    const events = this.getAllEvents();
    const map = new Map<string, Investigation>();

    for (const event of events) {
      const invId = (event.context['investigation_id'] as string | undefined)
        ?? `inv_${event.entity_id}`;

      if (!map.has(invId)) {
        map.set(invId, {
          investigation_id: invId,
          entity_id:   event.entity_id,
          entity_name: event.entity_name,
          entity_type: event.entity_type,
          started_at:  event.timestamp,
          ended_at:    event.timestamp,
          status:      'monitoring',
          events:      [],
        });
      }

      const inv = map.get(invId)!;
      inv.events.push(event);
      inv.ended_at = event.timestamp;
    }

    const result: Investigation[] = [];
    for (const inv of map.values()) {
      inv.status = deriveInvestigationStatus(inv.events.map(e => e.event_type));
      result.push(inv);
    }
    return result.sort((a, b) => a.started_at.localeCompare(b.started_at));
  }

  // ── GET /latest_state ─────────────────────────────────────────────────────

  getLatestState(): LatestEntityState[] {
    const events = this.getAllEvents();
    const map = new Map<string, LatestEntityState>();

    for (const event of events) {
      const eid = event.entity_id;
      if (!map.has(eid)) {
        map.set(eid, {
          entity_id:       eid,
          entity_name:     event.entity_name,
          entity_type:     event.entity_type,
          status:          'stable',
          last_event_type: null,
          last_updated:    event.timestamp,
          severity:        null,
          current_score:   null,
        });
      }

      const s = map.get(eid)!;
      s.last_event_type = event.event_type;
      s.last_updated    = event.timestamp;

      switch (event.event_type) {
        case 'rule_breached':
          s.status   = 'breached';
          s.severity = (event.context['severity'] as string) ?? null;
          break;
        case 'focus_selected':
        case 'investigation_started':
        case 'lineage_traced':
        case 'risk_assessed':
          s.status = 'investigating';
          break;
        case 'recommendation_created':
        case 'changes_applied':
          s.status = 'pending';
          break;
        case 'outcome_measured': {
          const before = (event.metrics['score_before'] as number) ?? 100;
          const after  = (event.metrics['score_after']  as number) ?? 100;
          s.current_score = after;
          s.status        = after >= before ? 'stable' : 'declining';
          break;
        }
        case 'learning_updated':
          s.status = 'stable';
          break;
      }
    }

    return Array.from(map.values());
  }

  // ── GET /learning_summary ─────────────────────────────────────────────────

  getLearningSummary(): LearningSummary[] {
    let events: EventLog[];

    if (this.db) {
      const rows = this.db.prepare(`
        SELECT * FROM EVENT_LOG
        WHERE event_type IN ('recommendation_created','outcome_measured','learning_updated')
        ORDER BY timestamp ASC, event_id ASC
      `).all() as Record<string, unknown>[];
      events = rows.map(r => this.parseRow(r));
    } else {
      events = this.memoryEvents.filter(e =>
        e.event_type === 'recommendation_created' ||
        e.event_type === 'outcome_measured' ||
        e.event_type === 'learning_updated'
      );
    }

    const map = new Map<string, LearningSummary>();

    for (const event of events) {
      switch (event.event_type) {
        case 'recommendation_created': {
          const recId = (event.context['recommendation_id'] as string) ?? String(event.event_id);
          map.set(recId, {
            recommendation_id: recId,
            entity_name:       event.entity_name,
            entity_id:         event.entity_id,
            explanation:       event.explanation,
            created_at:        event.timestamp,
            confidence:        (event.metrics['confidence_score'] as number) ?? 0,
            estimated_impact:  (event.metrics['estimated_impact'] as number) ?? 0,
            outcomes:          [],
            learning:          null,
          });
          break;
        }
        case 'outcome_measured': {
          const recId = event.context['recommendation_id'] as string;
          if (recId && map.has(recId)) {
            const outcome: Outcome = {
              measured_at:     event.timestamp,
              score_before:    (event.metrics['score_before'] as number) ?? 0,
              score_after:     (event.metrics['score_after']  as number) ?? 0,
              improvement_pct: (event.metrics['improvement_pct'] as number) ?? 0,
              breach_resolved: Boolean(event.metrics['breach_resolved']),
            };
            map.get(recId)!.outcomes.push(outcome);
          }
          break;
        }
        case 'learning_updated': {
          const recId = event.context['recommendation_id'] as string;
          if (recId && map.has(recId)) {
            const learning: LearningRecord = {
              pattern:          (event.context['pattern'] as string) ?? '',
              reinforcement:    (event.context['reinforcement'] as string) ?? '',
              confidence_delta: (event.metrics['confidence_delta'] as number) ?? 0,
              new_confidence:   (event.metrics['new_confidence'] as number) ?? 0,
              explanation:      event.explanation,
            };
            map.get(recId)!.learning = learning;
          }
          break;
        }
      }
    }

    return Array.from(map.values());
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function safeJson(s: string): Record<string, unknown> {
  try { return (JSON.parse(s) as Record<string, unknown>) ?? {}; }
  catch { return {}; }
}

function deriveInvestigationStatus(types: string[]): InvestigationStatus {
  const set = new Set(types);
  if (set.has('learning_updated'))          return 'completed';
  if (set.has('outcome_measured'))          return 'resolved';
  if (set.has('recommendation_created') ||
      set.has('changes_applied'))           return 'pending';
  if (set.has('risk_assessed') ||
      set.has('lineage_traced'))            return 'active';
  if (set.has('investigation_started'))     return 'active';
  return 'monitoring';
}
