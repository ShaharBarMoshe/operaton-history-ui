import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The dev proxy injects Basic auth from .env.local, so credentials never reach the bundle.
// Only VITE_* variables are exposed to client code; ENGINE_* stay on the dev server.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.ENGINE_URL || 'http://localhost:8080';
  const user = env.ENGINE_USER;
  const password = env.ENGINE_PASSWORD;
  const authorization =
    user && password ? `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` : undefined;

  const proxy = {
    '/engine-rest': {
      target,
      changeOrigin: true,
      headers: authorization ? { Authorization: authorization } : undefined,
      // Without this the engine's `WWW-Authenticate: Basic` makes the browser open its own login prompt on
      // a 401, and the dashboard could never show its credentials hint.
      configure: (proxyServer: {
        on: (event: 'proxyRes', cb: (res: { headers: Record<string, unknown> }) => void) => void;
      }) => {
        proxyServer.on('proxyRes', (res) => {
          delete res.headers['www-authenticate'];
        });
      },
    },
  };

  return {
    plugins: [react()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, proxy },
    build: {
      rollupOptions: {
        output: {
          // Keep the heavy diagram and chart libraries out of the entry chunk.
          manualChunks(id: string) {
            if (id.includes('node_modules/bpmn-js') || id.includes('node_modules/diagram-js')) return 'bpmn';
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) return 'charts';
            if (/node_modules\/(zod|date-fns)\//.test(id)) return 'lib';
            if (/node_modules\/(react|react-dom|react-router|scheduler|@tanstack)\//.test(id)) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});
