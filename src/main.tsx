import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import '@fontsource-variable/public-sans';
import './styles/tokens.css';
import './styles/app.css';
import { AppProviders } from './app/providers';
import { createQueryClient } from './app/queryClient';
import { createAppRouter } from './app/router';
import { EngineRestMetricsSource } from './features/metrics/EngineRestMetricsSource';

const queryClient = createQueryClient();
const source = new EngineRestMetricsSource();
const router = createAppRouter();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders queryClient={queryClient} source={source}>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
);
