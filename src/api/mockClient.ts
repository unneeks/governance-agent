import type { Tde, BusinessTerm, DqRule, LineageResult } from '../types';
import type { IGovernanceApi } from './interfaces';

// ── Seed data ─────────────────────────────────────────────────────────────────
// Realistic mock responses covering all TDE types and DQ rule categories.

const TDE_CATALOG: Record<string, Tde> = {
  // column TDEs
  'customer_id':     { tde_id: 'tde_col_001', tde_type: 'column', tde_name: 'customer_id',     tde_path: 'analytics.fct_orders.customer_id',        description: 'Unique identifier linking an order to its customer', metadata: { data_type: 'BIGINT', nullable: false } },
  'order_id':        { tde_id: 'tde_col_002', tde_type: 'column', tde_name: 'order_id',         tde_path: 'analytics.fct_orders.order_id',            description: 'Unique order transaction identifier',                metadata: { data_type: 'BIGINT', nullable: false } },
  'order_amount':    { tde_id: 'tde_col_003', tde_type: 'column', tde_name: 'order_amount',     tde_path: 'analytics.fct_orders.order_amount',        description: 'Total monetary value of the order',                  metadata: { data_type: 'DECIMAL(18,2)', nullable: true } },
  'email':           { tde_id: 'tde_col_004', tde_type: 'column', tde_name: 'email',             tde_path: 'analytics.dim_customers.email',            description: 'Customer email address (PII)',                        metadata: { data_type: 'VARCHAR(255)', nullable: true, pii: true } },
  'first_name':      { tde_id: 'tde_col_005', tde_type: 'column', tde_name: 'first_name',       tde_path: 'analytics.dim_customers.first_name',       description: 'Customer first name (PII)',                           metadata: { data_type: 'VARCHAR(100)', nullable: true, pii: true } },
  'last_name':       { tde_id: 'tde_col_006', tde_type: 'column', tde_name: 'last_name',        tde_path: 'analytics.dim_customers.last_name',        description: 'Customer last name (PII)',                            metadata: { data_type: 'VARCHAR(100)', nullable: true, pii: true } },
  'created_at':      { tde_id: 'tde_col_007', tde_type: 'column', tde_name: 'created_at',       tde_path: 'analytics.fct_orders.created_at',          description: 'Timestamp of order creation',                        metadata: { data_type: 'TIMESTAMP', nullable: false } },
  'order_count':     { tde_id: 'tde_col_008', tde_type: 'column', tde_name: 'order_count',      tde_path: 'analytics.dim_customers.order_count',      description: 'Total number of orders by this customer',            metadata: { data_type: 'INTEGER', nullable: false } },
  'lifetime_value':  { tde_id: 'tde_col_009', tde_type: 'column', tde_name: 'lifetime_value',   tde_path: 'analytics.dim_customers.lifetime_value',   description: 'Cumulative revenue attributed to this customer',      metadata: { data_type: 'DECIMAL(18,2)', nullable: true } },
  'product_id':      { tde_id: 'tde_col_010', tde_type: 'column', tde_name: 'product_id',       tde_path: 'analytics.fct_orders.product_id',          description: 'Product SKU reference',                              metadata: { data_type: 'VARCHAR(50)', nullable: false } },
  'status':          { tde_id: 'tde_col_011', tde_type: 'column', tde_name: 'status',            tde_path: 'analytics.fct_orders.status',              description: 'Order lifecycle status',                             metadata: { data_type: 'VARCHAR(30)', nullable: false } },
  'currency':        { tde_id: 'tde_col_012', tde_type: 'column', tde_name: 'currency',          tde_path: 'analytics.fct_orders.currency',            description: 'ISO 4217 currency code for order amount',            metadata: { data_type: 'CHAR(3)', nullable: false } },
  'deal_id':         { tde_id: 'tde_col_013', tde_type: 'column', tde_name: 'deal_id',           tde_path: 'analytics.fct_pipeline.deal_id',           description: 'CRM deal identifier (composite, multi-source)',      metadata: { data_type: 'UUID', nullable: false } },
  'deal_amount':     { tde_id: 'tde_col_014', tde_type: 'column', tde_name: 'deal_amount',       tde_path: 'analytics.fct_pipeline.deal_amount',       description: 'Estimated deal value in base currency',              metadata: { data_type: 'DECIMAL(18,2)', nullable: true } },
  'ssn':             { tde_id: 'tde_col_015', tde_type: 'column', tde_name: 'ssn',               tde_path: 'hr.dim_employees.ssn',                     description: 'Social Security Number (highly sensitive PII)',       metadata: { data_type: 'CHAR(11)', nullable: true, pii: true, sensitivity: 'restricted' } },
  'description':     { tde_id: 'tde_col_016', tde_type: 'column', tde_name: 'description',       tde_path: 'analytics.dim_products.description',       description: 'Product description text',                           metadata: { data_type: 'TEXT', nullable: true } },
};

// DQ Rule sets per business domain
const DQ_RULES: Record<string, DqRule[]> = {
  'bt_001': [ // Customer Master Record
    { rule_id: 'dqr_001', rule_name: 'not_null_customer_id',           rule_type: 'completeness',          severity: 'critical', description: 'customer_id must never be null' },
    { rule_id: 'dqr_002', rule_name: 'unique_customer_id',             rule_type: 'uniqueness',            severity: 'high',     description: 'customer_id must be unique across the entity' },
    { rule_id: 'dqr_003', rule_name: 'referential_integrity_customer', rule_type: 'referential_integrity', severity: 'high',     description: 'customer_id must reference a valid dim_customers entry' },
    { rule_id: 'dqr_004', rule_name: 'customer_id_positive',           rule_type: 'accuracy',              severity: 'medium',   description: 'customer_id must be a positive integer' },
  ],
  'bt_002': [ // Order Transaction
    { rule_id: 'dqr_005', rule_name: 'not_null_order_id',              rule_type: 'completeness',          severity: 'critical', description: 'order_id must never be null' },
    { rule_id: 'dqr_006', rule_name: 'unique_order_id',                rule_type: 'uniqueness',            severity: 'critical', description: 'order_id must be globally unique' },
    { rule_id: 'dqr_007', rule_name: 'order_amount_non_negative',      rule_type: 'accuracy',              severity: 'high',     description: 'order_amount must be >= 0' },
    { rule_id: 'dqr_008', rule_name: 'order_status_accepted_values',   rule_type: 'consistency',           severity: 'medium',   description: 'status must be one of: placed, shipped, delivered, cancelled, refunded' },
  ],
  'bt_003': [ // PII Customer Contact
    { rule_id: 'dqr_009', rule_name: 'email_format_valid',             rule_type: 'accuracy',              severity: 'high',     description: 'email must match RFC 5322 format' },
    { rule_id: 'dqr_010', rule_name: 'pii_masking_email',              rule_type: 'pii_masking',           severity: 'critical', description: 'email must be masked for non-privileged roles' },
    { rule_id: 'dqr_011', rule_name: 'pii_masking_name',               rule_type: 'pii_masking',           severity: 'high',     description: 'first_name and last_name must be masked for analyst_role' },
  ],
  'bt_004': [ // Order Freshness SLA
    { rule_id: 'dqr_012', rule_name: 'created_at_not_null',            rule_type: 'completeness',          severity: 'high',     description: 'created_at must not be null' },
    { rule_id: 'dqr_013', rule_name: 'freshness_sla_24h',              rule_type: 'freshness',             severity: 'critical', description: 'Data must be refreshed within 24 hours', threshold: 24 },
    { rule_id: 'dqr_014', rule_name: 'created_at_not_future',          rule_type: 'accuracy',              severity: 'medium',   description: 'created_at must not be in the future' },
  ],
  'bt_005': [ // Sales Pipeline Deal
    { rule_id: 'dqr_015', rule_name: 'deal_id_unique_composite',       rule_type: 'uniqueness',            severity: 'critical', description: 'deal_id must be unique via composite key across CRM sources' },
    { rule_id: 'dqr_016', rule_name: 'deal_amount_non_negative',       rule_type: 'accuracy',              severity: 'high',     description: 'deal_amount must be >= 0' },
  ],
  'bt_006': [ // Employee SSN (Restricted PII)
    { rule_id: 'dqr_017', rule_name: 'ssn_restricted_access',          rule_type: 'pii_masking',           severity: 'critical', description: 'SSN must only be accessible to HR privileged roles' },
    { rule_id: 'dqr_018', rule_name: 'ssn_format_valid',               rule_type: 'accuracy',              severity: 'high',     description: 'SSN must match XXX-XX-XXXX format' },
  ],
  'bt_007': [ // Product Catalog Completeness
    { rule_id: 'dqr_019', rule_name: 'description_not_null',           rule_type: 'completeness',          severity: 'high',     description: 'Product description must not be null' },
    { rule_id: 'dqr_020', rule_name: 'description_min_length',         rule_type: 'accuracy',              severity: 'medium',   description: 'Product description must be at least 20 characters', threshold: 20 },
  ],
};

const BUSINESS_TERMS: Record<string, BusinessTerm> = {
  'tde_col_001': { term_id: 'bt_001', term_name: 'Customer Master Record',      description: 'Authoritative representation of a customer entity',                  domain: 'Customer',  owner: 'data-governance@company.com', steward: 'Jane Smith',  linked_tdes: ['tde_col_001'], dq_rules: DQ_RULES['bt_001'] },
  'tde_col_002': { term_id: 'bt_002', term_name: 'Order Transaction',           description: 'A single commercial order transaction',                              domain: 'Commerce',  owner: 'data-governance@company.com', steward: 'Tom Lee',    linked_tdes: ['tde_col_002', 'tde_col_003'], dq_rules: DQ_RULES['bt_002'] },
  'tde_col_003': { term_id: 'bt_002', term_name: 'Order Transaction',           description: 'A single commercial order transaction',                              domain: 'Commerce',  owner: 'data-governance@company.com', steward: 'Tom Lee',    linked_tdes: ['tde_col_002', 'tde_col_003'], dq_rules: DQ_RULES['bt_002'] },
  'tde_col_004': { term_id: 'bt_003', term_name: 'PII Customer Contact',        description: 'Personally identifiable contact information for a customer',         domain: 'Customer',  owner: 'privacy@company.com',         steward: 'Alice Chen', linked_tdes: ['tde_col_004', 'tde_col_005', 'tde_col_006'], dq_rules: DQ_RULES['bt_003'] },
  'tde_col_005': { term_id: 'bt_003', term_name: 'PII Customer Contact',        description: 'Personally identifiable contact information for a customer',         domain: 'Customer',  owner: 'privacy@company.com',         steward: 'Alice Chen', linked_tdes: ['tde_col_004', 'tde_col_005', 'tde_col_006'], dq_rules: DQ_RULES['bt_003'] },
  'tde_col_006': { term_id: 'bt_003', term_name: 'PII Customer Contact',        description: 'Personally identifiable contact information for a customer',         domain: 'Customer',  owner: 'privacy@company.com',         steward: 'Alice Chen', linked_tdes: ['tde_col_004', 'tde_col_005', 'tde_col_006'], dq_rules: DQ_RULES['bt_003'] },
  'tde_col_007': { term_id: 'bt_004', term_name: 'Order Freshness SLA',         description: 'Timeliness requirement ensuring data is refreshed within SLA',       domain: 'Commerce',  owner: 'data-engineering@company.com',steward: 'Ben Park',   linked_tdes: ['tde_col_007'], dq_rules: DQ_RULES['bt_004'] },
  'tde_col_008': { term_id: 'bt_001', term_name: 'Customer Master Record',      description: 'Authoritative representation of a customer entity',                  domain: 'Customer',  owner: 'data-governance@company.com', steward: 'Jane Smith',  linked_tdes: ['tde_col_001'], dq_rules: DQ_RULES['bt_001'] },
  'tde_col_009': { term_id: 'bt_001', term_name: 'Customer Master Record',      description: 'Authoritative representation of a customer entity',                  domain: 'Customer',  owner: 'data-governance@company.com', steward: 'Jane Smith',  linked_tdes: ['tde_col_001'], dq_rules: DQ_RULES['bt_001'] },
  'tde_col_013': { term_id: 'bt_005', term_name: 'Sales Pipeline Deal',         description: 'A qualified sales opportunity aggregated from multiple CRM systems', domain: 'Sales',     owner: 'revenue-ops@company.com',     steward: 'Sara Wong',  linked_tdes: ['tde_col_013', 'tde_col_014'], dq_rules: DQ_RULES['bt_005'] },
  'tde_col_014': { term_id: 'bt_005', term_name: 'Sales Pipeline Deal',         description: 'A qualified sales opportunity aggregated from multiple CRM systems', domain: 'Sales',     owner: 'revenue-ops@company.com',     steward: 'Sara Wong',  linked_tdes: ['tde_col_013', 'tde_col_014'], dq_rules: DQ_RULES['bt_005'] },
  'tde_col_015': { term_id: 'bt_006', term_name: 'Employee SSN (Restricted)',   description: 'Highly sensitive employee social security number — restricted PII',   domain: 'HR',        owner: 'privacy@company.com',         steward: 'HR Steward', linked_tdes: ['tde_col_015'], dq_rules: DQ_RULES['bt_006'] },
  'tde_col_016': { term_id: 'bt_007', term_name: 'Product Catalog Completeness',description: 'Completeness requirement for product catalog descriptions',           domain: 'Product',   owner: 'catalog@company.com',         steward: 'Prod Team', linked_tdes: ['tde_col_016'], dq_rules: DQ_RULES['bt_007'] },
};

// Lineage mock — maps tde_id to upstream + downstream TDEs
const LINEAGE_MAP: Record<string, LineageResult> = {
  'tde_col_001': {
    tde_id: 'tde_col_001',
    upstream: [
      { tde_id: 'tde_col_src_01', tde_type: 'column',   tde_name: 'id',             tde_path: 'raw.customers.id',                          description: 'Source customer id from production DB',        metadata: {} },
      { tde_id: 'tde_tbl_001',    tde_type: 'table',    tde_name: 'customers',      tde_path: 'raw.customers',                             description: 'Raw customers table from production',          metadata: {} },
      { tde_id: 'tde_dbt_stg',    tde_type: 'dbt_file', tde_name: 'stg_customers',  tde_path: 'models/staging/stg_customers.sql',          description: 'Staging layer for customers',                  metadata: { materialized: 'view' } },
    ],
    downstream: [
      { tde_id: 'tde_dbt_rpt',    tde_type: 'dbt_file', tde_name: 'rpt_revenue',    tde_path: 'models/reports/rpt_revenue.sql',            description: 'Revenue reporting model',                      metadata: { materialized: 'table' } },
      { tde_id: 'tde_ia_001',     tde_type: 'interface_agreement', tde_name: 'CustomerAPI_v2', tde_path: 'agreements/customer_api_v2.yaml', description: 'External API contract for customer data',      metadata: {} },
    ],
  },
  'tde_col_002': {
    tde_id: 'tde_col_002',
    upstream: [
      { tde_id: 'tde_tbl_002',    tde_type: 'table',    tde_name: 'orders',         tde_path: 'raw.orders',                                description: 'Raw orders table',                             metadata: {} },
      { tde_id: 'tde_dbt_stg2',   tde_type: 'dbt_file', tde_name: 'stg_orders',     tde_path: 'models/staging/stg_orders.sql',             description: 'Staging layer for orders',                     metadata: { materialized: 'view' } },
    ],
    downstream: [
      { tde_id: 'tde_dbt_rpt',    tde_type: 'dbt_file', tde_name: 'rpt_revenue',    tde_path: 'models/reports/rpt_revenue.sql',            description: 'Revenue reporting model',                      metadata: {} },
      { tde_id: 'tde_dbt_360',    tde_type: 'dbt_file', tde_name: 'rpt_customer_360', tde_path: 'models/reports/rpt_customer_360.sql',     description: '360° customer view',                           metadata: {} },
    ],
  },
};

// ── Mock API Client ────────────────────────────────────────────────────────────

export class MockGovernanceApi implements IGovernanceApi {
  async getTde(attributeName: string, _modelName: string): Promise<Tde | null> {
    // Exact match first
    const tde = TDE_CATALOG[attributeName.toLowerCase()];
    if (tde) return tde;

    // Partial match (alias scenarios)
    const partial = Object.values(TDE_CATALOG).find(t =>
      t.tde_name.toLowerCase().includes(attributeName.toLowerCase())
    );
    if (partial) return partial;

    // Synthetic fallback for unknown attributes
    return {
      tde_id:      `tde_col_gen_${attributeName}`,
      tde_type:    'column',
      tde_name:    attributeName,
      tde_path:    `analytics.unknown.${attributeName}`,
      description: `Auto-discovered column: ${attributeName}`,
      metadata:    { data_type: 'UNKNOWN', nullable: true },
    };
  }

  async getBusinessTermsForTde(tdeId: string): Promise<BusinessTerm[]> {
    const term = BUSINESS_TERMS[tdeId];
    if (term) return [term];

    // Generic fallback for synthetic TDEs
    return [{
      term_id:     `bt_gen_${tdeId}`,
      term_name:   `Data Element: ${tdeId}`,
      description: 'Auto-generated business term for unmapped TDE',
      domain:      'Unknown',
      owner:       'data-governance@company.com',
      steward:     'Unassigned',
      linked_tdes: [tdeId],
      dq_rules: [
        { rule_id: `dqr_gen_${tdeId}_nn`, rule_name: `not_null_${tdeId}`, rule_type: 'completeness', severity: 'medium', description: 'Column should not be null' },
      ],
    }];
  }

  async getLineage(tdeId: string): Promise<LineageResult> {
    return LINEAGE_MAP[tdeId] ?? {
      tde_id:     tdeId,
      upstream:   [],
      downstream: [],
    };
  }
}
