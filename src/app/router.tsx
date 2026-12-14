import { createBrowserRouter } from 'react-router';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';
import { InstancePage, InstancesPage, Page, ProcessPage } from './lazyPages';

/** Route table (P5.7). Exported separately so tests can build a memory router from it. */
export const routes = [
  {
    path: '/',
    element: (
      <ErrorBoundary>
        <AppShell />
      </ErrorBoundary>
    ),
    children: [
      { index: true, element: <OverviewPage /> },
      {
        path: 'processes/:key',
        element: (
          <Page>
            <ProcessPage />
          </Page>
        ),
      },
      {
        path: 'instances',
        element: (
          <Page>
            <InstancesPage />
          </Page>
        ),
      },
      {
        path: 'instances/:id',
        element: (
          <Page>
            <InstancePage />
          </Page>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
