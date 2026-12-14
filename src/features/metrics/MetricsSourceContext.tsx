import type { ReactNode } from 'react';
import type { MetricsSource } from './MetricsSource';

import { MetricsSourceContext } from './metricsSourceContextValue';

/** Inject the data source. Tests pass a fake; the app passes an EngineRestMetricsSource. */
export function MetricsSourceProvider({ source, children }: { source: MetricsSource; children: ReactNode }) {
  return <MetricsSourceContext.Provider value={source}>{children}</MetricsSourceContext.Provider>;
}
