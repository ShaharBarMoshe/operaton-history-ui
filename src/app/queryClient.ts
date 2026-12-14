import { QueryCache, QueryClient } from '@tanstack/react-query';
import { isEngineApiError } from '@/api/errors';
import { engineKeys } from '@/features/metrics/queryKeys';

/**
 * staleTime 30 s, one retry, no refetch on window focus (history changes slowly). Auth, schema and
 * abort errors are not retried. Connection and auth failures re-check the engine health probe so the
 * banner appears promptly.
 */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.queryKey[0] === engineKeys.health[0]) return;
        if (isEngineApiError(error) && (error.kind === 'unreachable' || error.kind === 'auth')) {
          void client.invalidateQueries({ queryKey: engineKeys.health });
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (
            isEngineApiError(error) &&
            (error.kind === 'auth' || error.kind === 'parse' || error.kind === 'aborted')
          ) {
            return false;
          }
          return failureCount < 1;
        },
      },
    },
  });
  return client;
}
