import { lazy, Suspense, type ReactNode } from 'react';

// The drill-down and instance pages pull in bpmn-js; load them on demand.
export const ProcessPage = lazy(() =>
  import('@/pages/ProcessPage').then((m) => ({ default: m.ProcessPage })),
);
export const InstancesPage = lazy(() =>
  import('@/pages/InstancesPage').then((m) => ({ default: m.InstancesPage })),
);
export const InstancePage = lazy(() =>
  import('@/pages/InstancePage').then((m) => ({ default: m.InstancePage })),
);

export function Page({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="panel-state">
          <progress className="panel-state__progress" aria-label="Loading page" />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
