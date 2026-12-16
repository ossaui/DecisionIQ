'use client';

import React from 'react';

export function ChartLoadingState({ label = 'Loading visualization…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[160px] flex-col gap-3 p-2">
      <span className="sr-only">{label}</span>
      <div className="diq-skeleton h-4 w-1/3" />
      <div className="diq-skeleton flex-1 min-h-[110px] w-full" />
      <div className="flex gap-2">
        <div className="diq-skeleton h-3 w-16" />
        <div className="diq-skeleton h-3 w-16" />
        <div className="diq-skeleton h-3 w-16" />
      </div>
    </div>
  );
}
