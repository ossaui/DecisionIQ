import type { AnalyticalContract, ConnectorAdapter } from './types';

export const grafanaConnector: ConnectorAdapter = {
  config: {
    id: 'grafana',
    label: 'Grafana OSS',
    license: 'AGPL-3.0',
    requiredEnv: ['GRAFANA_URL', 'GRAFANA_SERVICE_ACCOUNT_TOKEN'],
    docsUrl: 'https://grafana.com/docs/grafana/latest/',
    optional: true,
  },
  buildReadModel(contract: AnalyticalContract) {
    return {
      format: 'decisioniq.analytical.v1',
      target: 'grafana',
      ...contract,
    };
  },
  async healthCheck() {
    return {
      ok: false,
      message: 'Grafana is an optional Phase 3 service. No endpoint is configured in Phase 2.',
    };
  },
};
