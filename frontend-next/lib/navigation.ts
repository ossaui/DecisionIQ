import type { NavPage } from '@/types/decisioniq';

// This primary action is intentionally separate from the dropdown groups.
export const AI_ANALYST_NAV_ITEM = { id: 'ai_analyst', label: 'AI Analyst', icon: 'auto_awesome' } as const;

export const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: NavPage; label: string; icon: string }>;
}> = [
  {
    group: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: 'insights' },
      { id: 'projects', label: 'Projects', icon: 'folder_open' },
      { id: 'datasets', label: 'Datasets & Upload', icon: 'upload_file' },
      { id: 'explorer', label: 'Dataset Explorer', icon: 'table_chart' },
    ],
  },
  {
    group: 'Data Trust',
    items: [
      { id: 'quality', label: 'Data Quality', icon: 'verified' },
      { id: 'contracts', label: 'Contracts & Rules', icon: 'gavel' },
      { id: 'consistency', label: 'Consistency & Clean', icon: 'compare_arrows' },
      { id: 'anomalies', label: 'Anomaly Intelligence', icon: 'warning_amber' },
      { id: 'drift', label: 'Drift Monitoring', icon: 'trending_flat' },
    ],
  },
  {
    group: 'Analytics',
    items: [
      { id: 'statistics', label: 'Statistical Intelligence', icon: 'bar_chart' },
      { id: 'missing', label: 'Missing-Value Intel', icon: 'grid_off' },
      { id: 'relationships', label: 'Relationship Network', icon: 'hub' },
      { id: 'temporal', label: 'Temporal Intelligence', icon: 'schedule' },
      { id: 'business', label: 'Business Intelligence', icon: 'monitoring' },
      { id: 'diagnostics', label: 'Diagnostic Root-Cause', icon: 'troubleshoot' },
    ],
  },
  {
    group: 'Predictive',
    items: [
      { id: 'ml_studio', label: 'ML Studio & Compare', icon: 'model_training' },
      { id: 'forecasting', label: 'Forecasting', icon: 'show_chart' },
      { id: 'explainability', label: 'Explainability & Card', icon: 'psychology' },
    ],
  },
  {
    group: 'Decision',
    items: [
      { id: 'decision_studio', label: 'Decision & Simulator', icon: 'tune' },
      { id: 'decision_trust', label: 'Decision Reliability', icon: 'shield' },
    ],
  },
  {
    group: 'Resources',
    items: [
      { id: 'reports', label: 'Automated Reports', icon: 'description' },
      { id: 'benchmark', label: 'Benchmarks', icon: 'speed' },
      { id: 'docs', label: 'User Guide', icon: 'menu_book' },
    ],
  },
];

export const PAGE_TO_PATH: Record<NavPage, string> = {
  overview: '/overview',
  projects: '/projects',
  datasets: '/datasets',
  explorer: '/explorer',
  quality: '/quality',
  contracts: '/contracts',
  consistency: '/consistency',
  anomalies: '/anomalies',
  drift: '/drift',
  statistics: '/statistics',
  missing: '/missing',
  relationships: '/relationships',
  temporal: '/temporal',
  business: '/business',
  diagnostics: '/diagnostics',
  ml_studio: '/ml-studio',
  forecasting: '/forecasting',
  explainability: '/explainability',
  decision_studio: '/decision-studio',
  decision_trust: '/decision-trust',
  ai_analyst: '/ai-analyst',
  reports: '/reports',
  benchmark: '/benchmark',
  docs: '/docs',
};

export const PATH_TO_PAGE: Record<string, NavPage> = Object.fromEntries(
  Object.entries(PAGE_TO_PATH).map(([page, path]) => [path, page as NavPage]),
) as Record<string, NavPage>;

export function pageFromPathname(pathname: string): NavPage {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return PATH_TO_PAGE[normalized] ?? 'overview';
}
