'use client';

import React from 'react';

export function ChartErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-md border border-light-error/40 dark:border-dark-error/40 bg-light-error-container/30 dark:bg-dark-error-container/20 p-6 text-center">
      <span className="material-symbols-outlined text-[22px] text-light-error dark:text-dark-error" aria-hidden="true">
        error
      </span>
      <p className="text-body-sm text-light-on-surface dark:text-dark-on-surface max-w-prose">{message || 'This visualization could not load the analytical response.'}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="diq-btn-secondary py-1 px-3 text-label-md">
          Retry
        </button>
      )}
    </div>
  );
}
