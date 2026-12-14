/**
 * A small fake engine for unit tests, built only from the recorded fixtures.
 *
 * 1. A request that matches a manifest entry exactly (method, path, query as a set, POST body) gets the
 *    recorded response with the recorded status.
 * 2. Otherwise a rule answers from the fixture data: lists are filtered from the pool of recorded
 *    instances / incidents / activities; count calls for arbitrary time windows (chart buckets, previous
 *    periods) get a deterministic synthetic number that respects the engine's invariants
 *    (completed <= finished, business errors <= completed, ...), so combined outcomes stay consistent.
 */
import { http, HttpResponse, type HttpHandler } from 'msw';
import { fixture, manifest, TEST_ENGINE, type ManifestEntry } from '../fixtures';

type Row = Record<string, unknown> & { id: string };
type Params = Map<string, string>;

const LIST_FILES = [
  'history-process-instance/loan-finished-page.json',
  'history-process-instance/post-not-in.json',
  'history-process-instance/running-page.json',
  'history-process-instance/stuck.json',
  'history-process-instance/terminated.json',
];

function instancePool(): Row[] {
  const byId = new Map<string, Row>();
  for (const f of LIST_FILES) for (const r of fixture<Row[]>(f)) byId.set(r.id, r);
  const one = fixture<Row>('history-process-instance/by-id.json');
  byId.set(one.id, one);
  return [...byId.values()];
}

function incidentPool(): Row[] {
  const byId = new Map<string, Row>();
  for (const f of ['history-incident/open.json', 'history-incident/stuck-instance.json'])
    for (const r of fixture<Row[]>(f)) byId.set(r.id, r);
  return [...byId.values()];
}

/** Instance ids recorded as "ended at EndEvent_Rejected" (loan). */
function rejectedIds(): Set<string> {
  return new Set(fixture<Row[]>('history-process-instance/page-error-ends.json').map((r) => r.id));
}

const SUCCESS_ENDS = new Set(['EndEvent_Shipped', 'EndEvent_Approved', 'EndEvent_Archived']);

function stringify(v: unknown): string {
  if (Array.isArray(v)) return v.map(String).join(',');
  return String(v);
}

function collectParams(url: URL, body: unknown): Params {
  const p: Params = new Map();
  url.searchParams.forEach((v, k) => p.set(k, v));
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (k === 'sorting' && Array.isArray(v) && v[0]) {
        const s = v[0] as { sortBy?: string; sortOrder?: string };
        if (s.sortBy) p.set('sortBy', s.sortBy);
        if (s.sortOrder) p.set('sortOrder', s.sortOrder);
      } else if (v !== null && v !== undefined) {
        p.set(k, stringify(v));
      }
    }
  }
  return p;
}

const list = (p: Params, k: string) => (p.get(k) ? p.get(k)!.split(',').filter(Boolean) : null);
const isTrue = (p: Params, k: string) => p.get(k) === 'true';

function filterInstances(p: Params): Row[] {
  const incidents = incidentPool();
  const anyIncident = new Set(incidents.map((i) => String(i.processInstanceId)));
  const openIncident = new Set(incidents.filter((i) => i.open).map((i) => String(i.processInstanceId)));
  const rejected = rejectedIds();
  const ids = list(p, 'processInstanceIds');
  const notIn = new Set(list(p, 'processInstanceIdNotIn') ?? []);
  const keys = list(p, 'processDefinitionKeyIn') ?? list(p, 'processDefinitionKey');
  const defId = p.get('processDefinitionId');
  const executed = list(p, 'executedActivityIdIn');

  let rows = instancePool().filter((r) => {
    if (ids && !ids.includes(r.id)) return false;
    if (notIn.has(r.id)) return false;
    if (keys && !keys.includes(String(r.processDefinitionKey))) return false;
    if (defId && r.processDefinitionId !== defId) return false;
    if (isTrue(p, 'finished') && !r.endTime) return false;
    if (isTrue(p, 'unfinished') && r.endTime) return false;
    if (isTrue(p, 'completed') && r.state !== 'COMPLETED') return false;
    if (isTrue(p, 'externallyTerminated') && r.state !== 'EXTERNALLY_TERMINATED') return false;
    if (isTrue(p, 'internallyTerminated') && r.state !== 'INTERNALLY_TERMINATED') return false;
    if (isTrue(p, 'withIncidents') && !anyIncident.has(r.id)) return false;
    if (p.get('incidentStatus') === 'open' && !openIncident.has(r.id)) return false;
    if (executed) {
      const atError = executed.includes('EndEvent_Rejected') && rejected.has(r.id);
      const atSuccess =
        executed.some((e) => SUCCESS_ENDS.has(e)) && r.state === 'COMPLETED' && !rejected.has(r.id);
      if (!atError && !atSuccess) return false;
    }
    return true;
  });

  const sortBy = p.get('sortBy');
  if (sortBy) {
    const field =
      sortBy === 'instanceId' ? 'id' : sortBy === 'duration' ? 'durationInMillis' : (sortBy as string);
    const dir = p.get('sortOrder') === 'desc' ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      const x = a[field] as string | number | null;
      const y = b[field] as string | number | null;
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (x < y ? -1 : 1) * dir;
    });
  }
  return rows;
}

function page<T>(rows: T[], p: Params): T[] {
  const first = Number(p.get('firstResult') ?? 0);
  const max = p.has('maxResults') ? Number(p.get('maxResults')) : rows.length;
  return rows.slice(first, first + max);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Deterministic count for a windowed /count call that was not recorded. */
export function syntheticCount(p: Params): number {
  const windowKey = p.get('finishedAfter') ?? p.get('startedAfter') ?? '';
  const n = 3 + (hash(`${windowKey}|${p.get('processDefinitionKey') ?? ''}`) % 12);
  if (p.has('startedAfter')) return n + 2;
  if (p.has('executedActivityIdIn')) return isTrue(p, 'withIncidents') ? 0 : 2;
  if (isTrue(p, 'withIncidents')) return 1;
  if (isTrue(p, 'completed')) return n - 1;
  return n;
}

function sameRequest(entry: ManifestEntry, p: Params, body: unknown): boolean {
  if (entry.method === 'POST' && JSON.stringify(entry.body) !== JSON.stringify(body)) return false;
  const keys = Object.keys(entry.query);
  if (keys.length !== p.size) return false;
  return keys.every((k) => p.get(k) === entry.query[k]);
}

function manifestMatch(method: string, path: string, url: URL, body: unknown) {
  const p: Params = new Map();
  url.searchParams.forEach((v, k) => p.set(k, v));
  const decoded = decodeURIComponent(path);
  return manifest.entries.find(
    (e) =>
      e.auth &&
      e.method === method &&
      decodeURIComponent(e.path) === decoded &&
      sameRequest(e, p, body),
  );
}

function engineError(status: number, message: string, type = 'InvalidRequestException') {
  return HttpResponse.json({ type, message, code: null }, { status });
}

async function readBody(request: Request): Promise<unknown> {
  if (request.method !== 'POST') return undefined;
  const text = await request.text();
  return text ? JSON.parse(text) : undefined;
}

/** Answer one engine request from the fixtures. Exported so tests can wrap it (e.g. delays). */
export async function fixtureResponse(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/engine-rest/, '');
  const body = await readBody(request);

  const exact = manifestMatch(request.method, path, url, body);
  if (exact) {
    const data = fixture(exact.file);
    return data === null
      ? new HttpResponse(null, { status: exact.status })
      : HttpResponse.json(data as object, { status: exact.status });
  }

  const p = collectParams(url, body);
  const m = (re: RegExp) => re.exec(decodeURIComponent(path));

  if (path === '/version') return HttpResponse.json(fixture('version/default.json'));
  if (path === '/process-definition') return HttpResponse.json(fixture('process-definition/all-versions.json'));
  const xml = m(/^\/process-definition\/(.+)\/xml$/);
  if (xml) {
    for (const key of ['order-fulfillment', 'loan-approval', 'invoice-approval']) {
      const f = fixture<{ id: string }>(`process-definition-xml/${key}.json`);
      if (f.id === xml[1]) return HttpResponse.json(f);
    }
    return engineError(404, `No matching definition with id ${xml[1]}`);
  }

  if (path === '/history/process-instance/count') {
    const windowed = ['startedAfter', 'finishedAfter'].some((k) => p.has(k));
    if (request.method === 'GET' && windowed) return HttpResponse.json({ count: syntheticCount(p) });
    return HttpResponse.json({ count: filterInstances(p).length });
  }
  if (path === '/history/process-instance') {
    return HttpResponse.json(page(filterInstances(p), p));
  }
  if (path === '/history/process-instance/report') {
    return HttpResponse.json(fixture('history-process-instance-report/duration-month.json'));
  }
  const one = m(/^\/history\/process-instance\/([^/]+)$/);
  if (one) {
    const row = instancePool().find((r) => r.id === one[1]);
    return row
      ? HttpResponse.json(row)
      : engineError(404, `Historic process instance with id ${one[1]} does not exist`);
  }

  if (path === '/history/incident' || path === '/history/incident/count') {
    const rows = incidentPool().filter(
      (i) =>
        (!p.get('processInstanceId') || i.processInstanceId === p.get('processInstanceId')) &&
        (!p.get('processDefinitionKey') || i.processDefinitionKey === p.get('processDefinitionKey')) &&
        (!p.get('processDefinitionId') || i.processDefinitionId === p.get('processDefinitionId')) &&
        (!isTrue(p, 'open') || i.open === true),
    );
    return path.endsWith('/count')
      ? HttpResponse.json({ count: rows.length })
      : HttpResponse.json(page(rows, p));
  }

  if (path === '/history/activity-instance' || path === '/history/activity-instance/count') {
    let rows: Row[] = [];
    const pi = p.get('processInstanceId');
    if (pi) {
      for (const f of ['finished-instance', 'stuck-instance']) {
        const r = fixture<Row[]>(`history-activity-instance/${f}.json`);
        if (r[0]?.processInstanceId === pi) rows = r;
      }
    } else if (p.get('processDefinitionId')) {
      rows = fixture<Row[]>('history-activity-instance/loan-definition-page.json').filter(
        (r) => r.processDefinitionId === p.get('processDefinitionId'),
      );
    }
    return path.endsWith('/count')
      ? HttpResponse.json({ count: rows.length })
      : HttpResponse.json(page(rows, p));
  }

  if (path === '/history/variable-instance') {
    const pi = p.get('processInstanceId');
    for (const f of ['finished-instance', 'stuck-instance']) {
      const r = fixture<Row[]>(`history-variable-instance/${f}.json`);
      if (r[0]?.processInstanceId === pi) return HttpResponse.json(r);
    }
    return HttpResponse.json([]);
  }

  return engineError(404, `No fake for ${request.method} ${path}`, 'NotFound');
}

export function engineHandlers(base = TEST_ENGINE): HttpHandler[] {
  return [
    http.get(`${base}/*`, ({ request }) => fixtureResponse(request)),
    http.post(`${base}/*`, ({ request }) => fixtureResponse(request)),
  ];
}
