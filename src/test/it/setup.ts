/** Integration setup: fail fast with a clear message when the engine is not up (`npm run test:it`). */
import { beforeAll } from 'vitest';
import { AUTH_HEADERS, ENGINE_REST } from './engine';

beforeAll(async () => {
  let status: number | string;
  try {
    status = (await fetch(`${ENGINE_REST}/version`, { headers: AUTH_HEADERS })).status;
  } catch (e) {
    status = e instanceof Error ? e.message : String(e);
  }
  if (status !== 200) {
    throw new Error(
      `Engine not usable at ${ENGINE_REST} (GET /version -> ${status}). Start it with "make seed" and check ENGINE_USER / ENGINE_PASSWORD.`,
    );
  }
});
