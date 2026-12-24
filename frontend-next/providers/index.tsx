'use client';

import { AuthProvider, useAuth } from './auth';
import { QueryProvider } from './query-provider';
import { WorkspaceProvider } from './workspace';

function AccountWorkspace({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <main className="min-h-screen grid place-items-center text-light-on-surface-variant" role="status">Opening DecisionIQ…</main>;
  // Account changes clear all in-memory query caches and selected datasets.
  return <QueryProvider key={user?.id || 'public'}><WorkspaceProvider>{children}</WorkspaceProvider></QueryProvider>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return <AuthProvider><AccountWorkspace>{children}</AccountWorkspace></AuthProvider>;
}
