'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';

/**
 * Thin wrapper around useQuery that forwards TanStack's AbortSignal.
 * New code should use this hook so a route change cancels in-flight requests.
 */
export function useApiQuery<T>(
  queryKey: readonly unknown[],
  queryFn: (signal: AbortSignal) => Promise<T>,
  enabled = true,
): UseQueryResult<T, Error> {
  return useQuery<T, Error>({
    queryKey,
    queryFn: ({ signal }) => queryFn(signal),
    enabled,
  });
}
