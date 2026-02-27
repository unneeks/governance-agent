import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import type { DbtAttribute, DbtConfig, DbtRef, ParsedDbtFile } from '../types';
import { logger } from '../logger';

// ── Regex patterns ────────────────────────────────────────────────────────────

const REF_RE    = /\{\{\s*ref\s*\(\s*['"]([^'"]+)['"]\s*(?:,\s*['"]([^'"]+)['"]\s*)?\)\s*\}\}/g;
const SOURCE_RE = /\{\{\s*source\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)\s*\}\}/g;
const VAR_RE    = /\{\{\s*var\s*\(\s*['"]([^'"]+)['"]\s*(?:,[^)]+)?\)\s*\}\}/g;
const CONFIG_RE = /\{\{\s*config\s*\(([\s\S]*?)\)\s*\}\}/;
const CTE_RE    = /\bwith\b[\s\S]*?\b(\w+)\s+as\s*\(/gi;
const JINJA_RE  = /\{\{.*?\}\}|\{%.*?%\}|\{#.*?#\}/gs;

// Column alias patterns: "expr AS alias" or bare "alias" in SELECT
const COL_AS_RE  = /\b(\w+(?:\.\w+)*)\s+[Aa][Ss]\s+(\w+)/g;
const SELECT_COL_RE = /^\s*(\w+)\s*$/;

export class DbtParser {
  constructor(private readonly copilotFamily: string = 'gpt-4o') {}

  async parseFile(filePath: string): Promise<ParsedDbtFile> {
    const sql = fs.readFileSync(filePath, 'utf8');
    const modelName = path.basename(filePath, path.extname(filePath));

    const refs    = this.extractRefs(sql);
    const vars    = this.extractVars(sql);
    const ctes    = this.extractCTEs(sql);
    const config  = this.extractConfig(sql);

    // Try LLM-assisted column extraction; fall back to regex
    let attributes: DbtAttribute[] = [];
    try {
      attributes = await this.extractAttributesWithLLM(sql, modelName);
    } catch (err) {
      logger.warn(`LLM column extraction failed for ${modelName}, using regex fallback: ${String(err)}`);
      attributes = this.extractAttributesRegex(sql);
    }

    logger.info(`Parsed ${modelName}: ${attributes.length} attributes, ${refs.length} refs, ${ctes.length} CTEs`);

    return { filePath, modelName, attributes, refs, vars, ctes, config, rawSql: sql };
  }

  // ── Stage 1: Regex extraction ─────────────────────────────────────────────

  extractRefs(sql: string): DbtRef[] {
    const refs: DbtRef[] = [];
    for (const m of sql.matchAll(REF_RE)) {
      // ref('model') or ref('package', 'model')
      refs.push({ type: 'ref', model: m[2] ?? m[1] });
    }
    for (const m of sql.matchAll(SOURCE_RE)) {
      refs.push({ type: 'source', model: m[2], source: m[1] });
    }
    return refs;
  }

  extractVars(sql: string): string[] {
    const vars: string[] = [];
    for (const m of sql.matchAll(VAR_RE)) {
      vars.push(m[1]);
    }
    return vars;
  }

  extractCTEs(sql: string): string[] {
    const ctes: string[] = [];
    const stripped = sql.replace(JINJA_RE, '');
    for (const m of stripped.matchAll(CTE_RE)) {
      ctes.push(m[1]);
    }
    return ctes;
  }

  extractConfig(sql: string): DbtConfig {
    const match = CONFIG_RE.exec(sql);
    if (!match) {
      return { materialized: 'view', tags: [], meta: {} };
    }
    const body = match[1];
    return {
      materialized: extractConfigValue(body, 'materialized') ?? 'view',
      unique_key:   extractConfigValue(body, 'unique_key'),
      tags:         extractConfigArray(body, 'tags'),
      meta:         {},
    };
  }

  // ── Stage 2: LLM column extraction ───────────────────────────────────────

  private async extractAttributesWithLLM(sql: string, modelName: string): Promise<DbtAttribute[]> {
    const models = await vscode.lm.selectChatModels({ vendor: 'copilot', family: this.copilotFamily });
    if (models.length === 0) {
      throw new Error('No Copilot LLM available');
    }

    const stripped = sql.replace(JINJA_RE, 'PLACEHOLDER');
    const prompt = `You are a dbt SQL parser. Extract the output columns from this dbt model.
Return ONLY valid JSON — no markdown, no explanation.

Model name: ${modelName}
SQL (Jinja stripped):
${stripped.substring(0, 3000)}

Return JSON in this exact format:
{"columns":[{"name":"string","alias":"string or null","cte_source":"string or null"}]}`;

    const messages = [
      vscode.LanguageModelChatMessage.User(prompt),
    ];

    const cts = new vscode.CancellationTokenSource();
    // Short timeout for structural parsing
    const timer = setTimeout(() => cts.cancel(), 15_000);

    try {
      const response = await models[0].sendRequest(messages, {}, cts.token);
      let text = '';
      for await (const chunk of response.text) {
        text += chunk;
      }
      clearTimeout(timer);

      const parsed = JSON.parse(extractJsonBlock(text)) as { columns: Array<{ name: string; alias: string | null; cte_source: string | null }> };
      return parsed.columns.map(c => ({
        name:      c.alias ?? c.name,
        alias:     c.alias ?? undefined,
        cteSource: c.cte_source ?? undefined,
      }));
    } finally {
      clearTimeout(timer);
      cts.dispose();
    }
  }

  // ── Fallback: regex column extraction ────────────────────────────────────

  extractAttributesRegex(sql: string): DbtAttribute[] {
    const stripped = sql.replace(JINJA_RE, '');
    const attrs: DbtAttribute[] = [];
    const seen = new Set<string>();

    // Extract aliased columns: "expr AS name"
    for (const m of stripped.matchAll(COL_AS_RE)) {
      const name = m[2];
      if (!seen.has(name)) {
        seen.add(name);
        attrs.push({ name, alias: name });
      }
    }

    // Extract bare column names from SELECT block (simple heuristic)
    const selectMatch = /\bselect\b([\s\S]+?)\bfrom\b/i.exec(stripped);
    if (selectMatch) {
      for (const part of selectMatch[1].split(',')) {
        const m = SELECT_COL_RE.exec(part.trim());
        if (m && !seen.has(m[1]) && m[1].toUpperCase() !== 'DISTINCT') {
          seen.add(m[1]);
          attrs.push({ name: m[1] });
        }
      }
    }

    return attrs;
  }
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function extractConfigValue(body: string, key: string): string | undefined {
  const re = new RegExp(`['"]?${key}['"]?\\s*=\\s*['"]([^'"]+)['"]`);
  return re.exec(body)?.[1];
}

function extractConfigArray(body: string, key: string): string[] {
  const re = new RegExp(`['"]?${key}['"]?\\s*=\\s*\\[([^\\]]+)\\]`);
  const match = re.exec(body);
  if (!match) return [];
  return match[1].split(',').map(s => s.trim().replace(/['"]/g, '')).filter(Boolean);
}

function extractJsonBlock(text: string): string {
  // Strip potential markdown code fences
  const fenced = /```(?:json)?\s*([\s\S]+?)\s*```/.exec(text);
  if (fenced) return fenced[1];
  // Find first { ... }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end !== -1) return text.substring(start, end + 1);
  return text;
}
