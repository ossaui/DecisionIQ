import type { AnalyticalContract, ConnectorAdapter } from './types';

export const supersetConnector: ConnectorAdapter = {
  config: {
    id: 'superset',
    label: 'Apache Superset',
    license: 'Apache-2.0',
    requiredEnv: ['SUPERSET_URL', 'SUPERSET_SERVICE_ACCOUNT_TOKEN'],
    docsUrl: 'https://superset.apache.org/docs/',
    optional: true,
  },
  buildReadModel(contract: AnalyticalContract) {
    return {
      format: 'decisioniq.analytical.v1',
      target: 'superset',
      ...contract,
    };
  },
  async healthCheck() {
    return {
      ok: false,
      message: 'Superset is an optional Phase 3 service. No endpoint is configured in Phase 2.',
    };
  },
};
