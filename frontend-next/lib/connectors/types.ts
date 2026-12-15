/**
 * Extension points for Grafana OSS and Apache Superset.
 *
 * Phase 2 defines the contract only. No connector makes network calls yet.
 * A future connector consumes AnalyticalContract, so both BI tools read the same data shape.
 */

export type ConnectorId = 'grafana' | 'superset';

export interface AnalyticalColumn {
  name: string;
  dtype: string;
  semanticRole?: string;
}

export interface AnalyticalContract {
  datasetId: string;
  datasetName: string;
  versionId: string | null;
  industry: string;
  rowCount: number;
  columnCount: number;
  columns: AnalyticalColumn[];
  qualityScore: number | null;
  generatedAt: string;
}

export interface ConnectorConfig {
  id: ConnectorId;
  label: string;
  license: string;
  requiredEnv: string[];
  docsUrl: string;
  optional: true;
}

export interface ConnectorHealth {
  ok: boolean;
  message: string;
}

export interface ConnectorAdapter {
  config: ConnectorConfig;
  /** Convert the DecisionIQ contract into a stable, JSON-serializable read model. */
  buildReadModel(contract: AnalyticalContract): Record<string, unknown>;
  /** Check whether the optional service is configured. Phase 2 always reports not configured. */
  healthCheck(): Promise<ConnectorHealth>;
}
