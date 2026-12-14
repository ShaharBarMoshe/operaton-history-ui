import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { describeError, isEngineApiError } from '@/api/errors';
import { useMetricsSource } from '@/features/metrics/useMetricsSource';
import { engineKeys } from '@/features/metrics/queryKeys';
import { AlertIcon, RetryIcon } from './icons';

/**
 * Global engine status (P10.5): a health probe on GET /version. Unreachable engine -> banner with retry;
 * 401/403 -> credentials hint. While the engine is down the probe re-checks every 5 s and recovers by
 * itself; a successful retry refetches every active query.
 */
export function EngineStatusBanner() {
  const source = useMetricsSource();
  const queryClient = useQueryClient();
  const health = useQuery({
    queryKey: engineKeys.health,
    queryFn: ({ signal }) => source.ping(signal),
    retry: false,
    staleTime: 60_000,
    refetchInterval: (q) => (q.state.status === 'error' ? 5_000 : 60_000),
    refetchOnWindowFocus: true,
  });

  // A re-probe of a query that never succeeded goes back to 'pending' (TanStack Query v5 clears the
  // error), so remember the last outage until a probe succeeds. Otherwise the banner (role=alert)
  // unmounts on every 5 s re-check and is announced again, and the recovery below never sees 'error'.
  const [lastError, setLastError] = useState<unknown>(null);
  if (health.isError && health.error !== lastError) setLastError(health.error);
  if (health.isSuccess && lastError !== null) setLastError(null);
  const error = health.isError ? health.error : health.isSuccess ? null : lastError;
  const kind = isEngineApiError(error) ? error.kind : 'unknown';
  const down = error !== null && (kind === 'unreachable' || kind === 'auth');

  // Recovered after an outage: reload the widgets that failed.
  const wasDown = useRef(false);
  useEffect(() => {
    if (wasDown.current && !down && health.isSuccess) {
      void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });
    }
    wasDown.current = down;
  }, [down, health.isSuccess, queryClient]);

  if (!down) return null;
  const info = describeError(error);

  const retry = async () => {
    const res = await health.refetch();
    if (res.isSuccess) await queryClient.refetchQueries({ type: 'active' });
  };

  return (
    <div className="engine-banner" role="alert" data-kind={kind} data-testid="engine-banner">
      <AlertIcon className="engine-banner__icon" />
      <div className="engine-banner__text">
        <p className="engine-banner__title">{info.title}</p>
        <p className="engine-banner__hint">{info.hint}</p>
      </div>
      <button type="button" className="button" onClick={() => void retry()} disabled={health.isFetching}>
        <RetryIcon /> {health.isFetching ? 'Checking…' : 'Retry'}
      </button>
    </div>
  );
}
