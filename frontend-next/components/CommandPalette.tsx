'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useWorkspace } from '@/providers/workspace';
import { AI_ANALYST_NAV_ITEM, NAV_GROUPS } from '@/lib/navigation';

export const CommandPalette: React.FC = () => {
  const { commandOpen, setCommandOpen, setPage, datasets, setActiveDatasetId, toggleTheme } = useWorkspace();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  useEffect(() => { if (!commandOpen) { setQuery(''); setSelected(0); } }, [commandOpen]);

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
    const analystItem = {
      id: `nav:${AI_ANALYST_NAV_ITEM.id}`,
      label: `${AI_ANALYST_NAV_ITEM.label} & SQL`,
      icon: AI_ANALYST_NAV_ITEM.icon,
      action: () => setPage(AI_ANALYST_NAV_ITEM.id),
    };
    const all = [analystItem, ...navItems, ...dsItems, ...utilItems];
    return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all.slice(0, 14);
  }, [query, datasets, setPage, setActiveDatasetId, toggleTheme]);

  const runItem = (index: number) => {
    const item = items[index];
    if (!item) return;
    item.action();
    setCommandOpen(false);
    setQuery('');
    setSelected(0);
  };

  if (!commandOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-start justify-center pt-24 px-4"
      onClick={() => setCommandOpen(false)}
      role="presentation"
    >
      <div
        className="diq-page-enter w-full max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="flex items-center gap-gutter-sm px-gutter-lg py-gutter-md border-b border-light-outline-variant dark:border-dark-outline-variant">
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">search</span>
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next = Math.max(0, Math.min(items.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1)));
                setSelected(next);
                document.getElementById(`command-result-${next}`)?.scrollIntoView({ block: 'nearest' });
              }
              if (e.key === 'Enter') { e.preventDefault(); runItem(selected); }
            }}
            placeholder="Jump to module, switch dataset, or run command..."
            aria-label="Search commands"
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
          {!items.length && <p className="p-5 text-body-sm text-light-on-surface-variant">No matching modules or datasets.</p>}
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              id={`command-result-${index}`}
              onClick={() => runItem(index)}
              onPointerMove={() => setSelected(index)}
              className={`w-full text-left px-gutter-lg py-gutter-md flex items-center gap-gutter-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ${selected === index ? 'bg-light-surface-container-high' : ''}`}
            >
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">{item.icon}</span>
              <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
