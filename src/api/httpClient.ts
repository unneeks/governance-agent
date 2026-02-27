import type { Tde, BusinessTerm, LineageResult } from '../types';
import type { IGovernanceApi } from './interfaces';
import { logger } from '../logger';

/**
 * HttpGovernanceApi — production client for a real governance API.
 * Endpoints expected:
 *   GET /tde?attribute={name}&model={model}
 *   GET /business-terms?tde_id={id}
 *   GET /lineage?tde_id={id}
 */
export class HttpGovernanceApi implements IGovernanceApi {
  constructor(private readonly baseUrl: string) {}

  async getTde(attributeName: string, modelName: string): Promise<Tde | null> {
    return this.get<Tde | null>(
      `/tde?attribute=${encodeURIComponent(attributeName)}&model=${encodeURIComponent(modelName)}`
    );
  }

  async getBusinessTermsForTde(tdeId: string): Promise<BusinessTerm[]> {
    return this.get<BusinessTerm[]>(
      `/business-terms?tde_id=${encodeURIComponent(tdeId)}`
    ) ?? [];
  }

  async getLineage(tdeId: string): Promise<LineageResult> {
    return this.get<LineageResult>(
      `/lineage?tde_id=${encodeURIComponent(tdeId)}`
    ) ?? { tde_id: tdeId, upstream: [], downstream: [] };
  }

  private async get<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    logger.debug(`API GET ${url}`);
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Governance API ${res.status}: ${url}`);
    }
    return res.json() as Promise<T>;
  }
}

/** Factory — returns mock or HTTP client based on VS Code settings. */
export function createApiClient(
  useMock: boolean,
  apiBaseUrl: string
): IGovernanceApi {
  if (useMock || !apiBaseUrl) {
    const { MockGovernanceApi } = require('./mockClient') as typeof import('./mockClient');
    return new MockGovernanceApi();
  }
  return new HttpGovernanceApi(apiBaseUrl);
}
