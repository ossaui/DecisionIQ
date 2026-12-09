import React, { useMemo, useState } from 'react';
import { useWorkspace } from '../stores/workspace';
import { NavPage } from '../types/decisioniq';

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
      { id: 'ai_analyst', label: 'AI Analyst & SQL', icon: 'auto_awesome' },
      { id: 'reports', label: 'Automated Reports', icon: 'description' },
      { id: 'benchmark', label: 'Benchmarks', icon: 'speed' },
      { id: 'docs', label: 'User Guide', icon: 'menu_book' },
    ],
  },
];

export const CommandPalette: React.FC = () => {
  const { commandOpen, setCommandOpen, setPage, datasets, setActiveDatasetId, toggleTheme } = useWorkspace();
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const navItems = NAV_GROUPS.flatMap((g) =>
      g.items.map((it) => ({
        id: `nav:${it.id}`,
        label: `${g.group} › ${it.label}`,
        icon: it.icon,
        action: () => setPage(it.id),
      })),
    );
    const dsItems = datasets.map((d) => ({
      id: `ds:${d.id}`,
      label: `Switch dataset: ${d.name} (${d.row_count.toLocaleString()} rows)`,
      icon: 'dataset',
      action: () => setActiveDatasetId(d.id),
    }));
    const utilItems = [
      { id: 'util:theme', label: 'Toggle Light / Dark Theme', icon: 'contrast', action: toggleTheme },
    ];
    const all = [...navItems, ...dsItems, ...utilItems];
    return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all.slice(0, 14);
  }, [query, datasets, setPage, setActiveDatasetId, toggleTheme]);

  if (!commandOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-24 px-4"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-gutter-sm px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary">search</span>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, switch dataset, or run command..."
            className="w-full bg-transparent text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandOpen(false)}
            className="text-mono-sm font-mono px-2 py-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant"
          >
            ESC
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-light-outline-variant/40 dark:divide-dark-outline-variant/40">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.action();
                setCommandOpen(false);
                setQuery('');
              }}
              className="w-full text-left px-gutter-lg py-gutter-md flex items-center gap-gutter-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
            >
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary">{item.icon}</span>
              <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
