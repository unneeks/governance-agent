import type { Tde, BusinessTerm, LineageResult } from '../types';

/**
 * IGovernanceApi — the contract for all governance data lookups.
 * Implemented by MockGovernanceApi (default) and HttpGovernanceApi (production).
 */
export interface IGovernanceApi {
  /**
   * Resolve a dbt attribute name (column, alias) to its Technical Data Element.
   * Returns null if the attribute is not found in the catalog.
   */
  getTde(attributeName: string, modelName: string): Promise<Tde | null>;

  /**
   * Fetch all Business Terms linked to a given TDE.
   * Each BusinessTerm includes its dq_rules[] directly.
   */
  getBusinessTermsForTde(tdeId: string): Promise<BusinessTerm[]>;

  /**
   * Fetch upstream and downstream TDE lineage for a given TDE.
   */
  getLineage(tdeId: string): Promise<LineageResult>;
}
