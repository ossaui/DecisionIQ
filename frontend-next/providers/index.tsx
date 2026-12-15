'use client';

import { QueryProvider } from './query-provider';
import { WorkspaceProvider } from './workspace';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <WorkspaceProvider>{children}</WorkspaceProvider>
    </QueryProvider>
  );
}
