import { useContext } from 'react';
import type { MetricsSource } from './MetricsSource';
import { MetricsSourceContext } from './metricsSourceContextValue';

export function useMetricsSource(): MetricsSource {
  const source = useContext(MetricsSourceContext);
  if (!source) throw new Error('useMetricsSource must be used inside <MetricsSourceProvider>');
  return source;
}
