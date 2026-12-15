'use client';

import { useEffect } from 'react';

export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('DecisionIQ workspace error:', error);
  }, [error]);

  return (
    <div className="diq-card flex flex-col items-start gap-gutter-md" role="alert">
      <h1 className="font-headline text-headline-md">This view could not load</h1>
      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
        The analytical request failed. The backend may be offline, or the dataset may have changed.
      </p>
      <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant break-all">
        {error.message}
      </p>
      <button type="button" onClick={reset} className="diq-btn-primary">
        Try again
      </button>
    </div>
  );
}
