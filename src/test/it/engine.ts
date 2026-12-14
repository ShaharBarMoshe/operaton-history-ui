/**
 * Integration-test helpers: the real engine on localhost (never mocked). Credentials come from the env
 * (ENGINE_URL, ENGINE_USER, ENGINE_PASSWORD; defaults: localhost:8080, demo/demo).
 *
 * The engine is shared with other agents and `/api/dev/simulate` can add instances at any time, so tests
 * never assume fixed totals: they compare the dashboard's numbers with direct REST calls made in the
 * same test, and `settled()` repeats a comparison when data moved in between.
 */
import { buildQuery, type QueryParams } from '@/api/client';
import { EngineRestMetricsSource } from '@/features/metrics/EngineRestMetricsSource';

export const ENGINE_URL = (process.env.ENGINE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
export const ENGINE_REST = `${ENGINE_URL}/engine-rest`;
const user = process.env.ENGINE_USER ?? 'demo';
const password = process.env.ENGINE_PASSWORD ?? 'demo';
export const AUTH_HEADERS = {
  Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
};

/** EngineRestMetricsSource calling the engine directly from Node (no Vite proxy). */
export function engineSource(options: ConstructorParameters<typeof EngineRestMetricsSource>[0] = {}) {
  return new EngineRestMetricsSource({ baseUrl: ENGINE_REST, headers: AUTH_HEADERS, ...options });
}

/** Direct REST call, independent of the app's client (only the shared query encoder). */
export async function rest<T = unknown>(
  path: string,
  params: QueryParams = {},
  init: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<T> {
  const qs = buildQuery(params);
  const res = await fetch(`${ENGINE_REST}${path}${qs ? `?${qs}` : ''}`, {
    method: init.method ?? 'GET',
    headers: { ...AUTH_HEADERS, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export async function count(path: string, params: QueryParams): Promise<number> {
  return (await rest<{ count: number }>(path, params)).count;
}

/**
 * Run `measure` until two consecutive results agree with `check` (data may move between the app's
 * call and the direct calls when someone simulates). Throws the last failure after `tries`.
 */
export async function settled<T>(measure: () => Promise<T>, check: (value: T) => void, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i += 1) {
    const value = await measure();
    try {
      check(value);
      return value;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
