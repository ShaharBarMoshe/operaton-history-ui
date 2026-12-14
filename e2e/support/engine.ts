/**
 * Direct engine access for E2E assertions (Node side of the test, not the browser). Self-contained: no
 * app imports, so a bug in the app's query code cannot hide behind the same bug here.
 */
export const ENGINE_URL = (process.env.ENGINE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
export const ENGINE_REST = `${ENGINE_URL}/engine-rest`;
const AUTH = `Basic ${Buffer.from(`${process.env.ENGINE_USER ?? 'demo'}:${process.env.ENGINE_PASSWORD ?? 'demo'}`).toString('base64')}`;

type Value = string | number | boolean | Date | string[];

const pad = (n: number, l = 2) => String(Math.abs(n)).padStart(l, '0');

/** yyyy-MM-dd'T'HH:mm:ss.SSSZ in local time, e.g. 2026-11-15T00:00:00.000+0200. */
export function engineDate(d: Date): string {
  const off = -d.getTimezoneOffset();
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:` +
    `${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}${pad(off % 60)}`
  );
}

function qs(params: Record<string, Value | undefined>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    s.set(k, v instanceof Date ? engineDate(v) : Array.isArray(v) ? v.join(',') : String(v));
  }
  const out = s.toString();
  return out ? `?${out}` : '';
}

export async function engine<T = unknown>(
  path: string,
  params: Record<string, Value | undefined> = {},
  init: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; base?: string; allowError?: boolean } = {},
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${init.base ?? ENGINE_REST}${path}${qs(params)}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok && !init.allowError) throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status}: ${text}`);
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

export async function count(path: string, params: Record<string, Value | undefined>): Promise<number> {
  return (await engine<{ count: number }>(path, params)).body.count;
}

/** A preset window as the dashboard resolves it: N whole local days ending today, [start, end). */
export function presetWindow(days: number, now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - days);
  return { start, end, last: new Date(end.getTime() - 1) };
}

export const started = (w: { start: Date; last: Date }, extra: Record<string, Value> = {}) =>
  count('/history/process-instance/count', { ...extra, startedAfter: w.start, startedBefore: w.last });

/** Technical failures finished in a window, per docs/metrics.md: terminated + completed with incidents. */
export async function technicalFailures(w: { start: Date; last: Date }, processKey?: string) {
  const F = { processDefinitionKey: processKey, finishedAfter: w.start, finishedBefore: w.last };
  const [ext, int, inc] = await Promise.all([
    count('/history/process-instance/count', { ...F, externallyTerminated: true }),
    count('/history/process-instance/count', { ...F, internallyTerminated: true }),
    count('/history/process-instance/count', { ...F, completed: true, withIncidents: true }),
  ]);
  return ext + int + inc;
}

/** Parse a tile / total like "2,212", "12.3K" or "38 instances" into a number (exact under 10,000). */
export function parseCount(text: string): number {
  const m = /([\d,.]+)\s*([KM])?/.exec(text.replace(/\u00a0/g, ' '));
  if (!m) throw new Error(`no number in "${text}"`);
  const n = Number(m[1]!.replace(/,/g, ''));
  return m[2] === 'K' ? n * 1000 : m[2] === 'M' ? n * 1_000_000 : n;
}

/**
 * Check a UI number against a count that can only grow while the test runs (other agents may simulate):
 * read the count before and after the UI value; the UI must lie between them, and equal them when the
 * data did not move.
 */
export async function between(before: number, ui: number, after: () => Promise<number>) {
  const a = await after();
  return { ok: ui >= before && ui <= a && (before !== a || ui === a), before, ui, after: a };
}
