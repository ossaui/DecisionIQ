'use client';

import React from 'react';

export function ChartEmptyState({ message = 'No analytical results are available for this chart.' }: { message?: string }) {
  return (
    <div role="status" className="flex min-h-[140px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-6 text-center">
      <span className="material-symbols-outlined text-[22px] text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true">
        query_stats
      </span>
      <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">{message}</p>
    </div>
  );
}
