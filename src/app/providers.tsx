import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { lazy, Suspense, type ReactNode } from 'react';
import { MetricsSourceProvider } from '@/features/metrics/MetricsSourceContext';
import type { MetricsSource } from '@/features/metrics/MetricsSource';

const Devtools = import.meta.env.DEV
  ? lazy(() => import('@tanstack/react-query-devtools').then((m) => ({ default: m.ReactQueryDevtools })))
  : null;

/** Everything the app needs except the router; tests wrap components with this and a fake source. */
export function AppProviders({
  queryClient,
  source,
  children,
}: {
  queryClient: QueryClient;
  source: MetricsSource;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <MetricsSourceProvider source={source}>{children}</MetricsSourceProvider>
      {Devtools && (
        <Suspense fallback={null}>
          <Devtools initialIsOpen={false} buttonPosition="bottom-left" />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}
