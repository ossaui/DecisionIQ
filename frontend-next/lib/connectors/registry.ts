import { grafanaConnector } from './grafana';
import { supersetConnector } from './superset';
import type { ConnectorAdapter, ConnectorId } from './types';

export const CONNECTORS: ConnectorAdapter[] = [grafanaConnector, supersetConnector];

export function getConnector(id: ConnectorId): ConnectorAdapter | undefined {
  return CONNECTORS.find((connector) => connector.config.id === id);
}
