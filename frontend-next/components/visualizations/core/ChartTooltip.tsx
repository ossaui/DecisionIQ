'use client';

import React from 'react';
import { formatUnit } from '@/lib/visualizations/formatters';

export interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

export function TooltipCard({ title, rows, footer }: { title?: string; rows: TooltipRow[]; footer?: string }) {
  return (
    <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-high px-3 py-2 shadow-lg text-body-sm max-w-xs">
      {title && <div className="font-label text-label-md mb-1 text-light-on-surface dark:text-dark-on-surface">{title}</div>}
      <div className="flex flex-col gap-0.5">
        {rows.map((row, index) => (
          <div key={`${row.label}-${index}`} className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {row.color && <span aria-hidden="true" className="inline-block w-2 h-2 rounded-full" style={{ background: row.color }} />}
              {row.label}
            </span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface dark:text-dark-on-surface">{row.value}</span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-1 pt-1 border-t border-light-outline-variant/60 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{footer}</div>}
    </div>
  );
}

interface RechartsPayloadItem {
  name?: string | number;
  value?: unknown;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

export interface RechartsTooltipProps {
  active?: boolean;
  payload?: RechartsPayloadItem[];
  label?: string | number;
  title?: string;
  unit?: string | null;
  footer?: string;
  valueFormatter?: (value: number, name: string) => string;
}

/** Shared Recharts tooltip content. Null values stay "Not available", never zero. */
export function RechartsTooltip({ active, payload, label, title, unit, footer, valueFormatter }: RechartsTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const rows: TooltipRow[] = [];
  for (const item of payload) {
    const name = String(item.name ?? item.dataKey ?? 'Value');
    if (item.value === null || item.value === undefined) continue;
    let value: string;
    if (typeof item.value === 'number') {
      value = valueFormatter ? valueFormatter(item.value, name) : formatUnit(item.value, unit);
    } else {
      value = String(item.value);
    }
    rows.push({ label: name, value, color: item.color });
  }
  if (rows.length === 0) return null;
  return <TooltipCard title={title || (label !== undefined ? String(label) : undefined)} rows={rows} footer={footer} />;
}
