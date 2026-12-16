'use client';

import React from 'react';

export interface LegendItem {
  label: string;
  color: string;
  style?: 'solid' | 'dashed' | 'band' | 'dot' | 'diamond';
  description?: string;
}

export function ChartLegend({ items, ariaLabel = 'Chart legend' }: { items: LegendItem[]; ariaLabel?: string }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label={ariaLabel} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5" title={item.description}>
          {item.style === 'dot' || item.style === 'diamond' ? (
            <span
              aria-hidden="true"
              className="inline-block w-2.5 h-2.5"
              style={{ background: item.color, borderRadius: item.style === 'dot' ? '9999px' : '2px', transform: item.style === 'diamond' ? 'rotate(45deg)' : undefined }}
            />
          ) : item.style === 'band' ? (
            <span aria-hidden="true" className="inline-block w-4 h-2.5 rounded-sm border" style={{ background: item.color, borderColor: item.color, opacity: 0.55 }} />
          ) : (
            <span
              aria-hidden="true"
              className="inline-block w-4"
              style={{ borderTop: `2px ${item.style === 'dashed' ? 'dashed' : 'solid'} ${item.color}` }}
            />
          )}
          <span>{item.label}</span>
          {item.style === 'dashed' && <span className="sr-only">(dashed line)</span>}
        </li>
      ))}
    </ul>
  );
}
