/** Render helpers: the real providers, a memory router and an EngineRestMetricsSource talking to MSW. */
import type { QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppProviders } from '@/app/providers';
import { createQueryClient } from '@/app/queryClient';
import { routes } from '@/app/router';
import {
  EngineRestMetricsSource,
  type EngineRestMetricsSourceOptions,
} from '@/features/metrics/EngineRestMetricsSource';
import type { MetricsSource } from '@/features/metrics/MetricsSource';
import { TEST_ENGINE } from './fixtures';

export function createTestSource(options: EngineRestMetricsSourceOptions = {}) {
  return new EngineRestMetricsSource({ baseUrl: TEST_ENGINE, ...options });
}

/** The app's query client, without retries so error states show at once. */
export function createTestQueryClient(): QueryClient {
  const client = createQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  return client;
}

interface Rendered extends RenderResult {
  router: ReturnType<typeof createMemoryRouter>;
  queryClient: QueryClient;
  source: MetricsSource;
  user: ReturnType<typeof userEvent.setup>;
}

function setup(
  routeObjects: Parameters<typeof createMemoryRouter>[0],
  path: string,
  opts: { source?: MetricsSource; queryClient?: QueryClient },
): Rendered {
  const source = opts.source ?? createTestSource();
  const queryClient = opts.queryClient ?? createTestQueryClient();
  const router = createMemoryRouter(routeObjects, { initialEntries: [path] });
  const user = userEvent.setup();
  const result = render(
    <AppProviders queryClient={queryClient} source={source}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...result, router, queryClient, source, user };
}

/** The whole app (shell + routes) at `path`. */
export function renderApp(path = '/', opts: { source?: MetricsSource; queryClient?: QueryClient } = {}) {
  return setup(routes, path, opts);
}

/** One component inside the providers and a router (so Links and useSearchParams work). */
export function renderWithProviders(
  ui: ReactNode,
  opts: { path?: string; source?: MetricsSource; queryClient?: QueryClient } = {},
) {
  return setup([{ path: '*', element: ui }], opts.path ?? '/', opts);
}

/** Current location of a memory router as `path?search`. */
export function locationOf(router: ReturnType<typeof createMemoryRouter>): string {
  const { pathname, search } = router.state.location;
  return `${pathname}${search}`;
}
