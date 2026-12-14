/**
 * Record contract fixtures from a running engine (P1.4 / P6.7).
 *
 *   npm run record-fixtures            # uses dashboard/.env.local, defaults to localhost:8080 demo/demo
 *   ENGINE_URL=... npm run record-fixtures -- --out src/test/fixtures
 *
 * Writes raw engine responses to `<out>/<endpoint>/<case>.json` (default out: src/test/fixtures) plus
 * `<out>/manifest.json` listing every request. Each JSON response is also parsed with the app's zod
 * schemas; a mismatch is reported and the script exits 1 (contract drift check, P6.I3).
 * Run it against a seeded engine (`make reset-db seed`) so lists are non-empty.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import {
  countSchema,
  durationReportSchema,
  historicActivityInstanceListSchema,
  historicIncidentListSchema,
  historicProcessInstanceListSchema,
  historicProcessInstanceSchema,
  historicVariableInstanceListSchema,
  processDefinitionListSchema,
  processDefinitionXmlSchema,
  versionSchema,
} from '../src/api/schemas.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

function loadEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) out[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
  }
  return out;
}

const fileEnv = { ...loadEnvFile(join(root, '.env')), ...loadEnvFile(join(root, '.env.local')) };
const env = (k: string, d: string) => process.env[k] ?? fileEnv[k] ?? d;
const ENGINE_URL = env('ENGINE_URL', 'http://localhost:8080').replace(/\/$/, '');
const BASE = `${ENGINE_URL}/engine-rest`;
const AUTH = `Basic ${Buffer.from(`${env('ENGINE_USER', 'demo')}:${env('ENGINE_PASSWORD', 'demo')}`).toString('base64')}`;
const outArg = process.argv.indexOf('--out');
const OUT = resolve(root, outArg > 0 ? process.argv[outArg + 1]! : 'src/test/fixtures');

/** Engine date format with local offset, e.g. 2026-11-14T00:00:00.000+0200. */
function engineDate(d: Date): string {
  const p = (n: number, l = 2) => String(Math.abs(n)).padStart(l, '0');
  const off = -d.getTimezoneOffset();
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:` +
    `${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}${p(off % 60)}`
  );
}

interface ManifestEntry {
  file: string;
  method: 'GET' | 'POST';
  path: string;
  query: Record<string, string>;
  body?: unknown;
  auth: boolean;
  status: number;
  schema: string | null;
  schemaOk: boolean | null;
}

const manifest: ManifestEntry[] = [];
let failures = 0;

async function record(
  file: string,
  path: string,
  query: Record<string, string | number | boolean> = {},
  schema: { name: string; zod: z.ZodType } | null = null,
  opts: { method?: 'GET' | 'POST'; body?: unknown; auth?: boolean } = {},
): Promise<unknown> {
  const q = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const qs = new URLSearchParams(q).toString();
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.auth !== false) headers.Authorization = AUTH;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${path}${qs ? `?${qs}` : ''}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { nonJsonBody: text.slice(0, 500) };
  }
  let schemaOk: boolean | null = null;
  if (schema && res.ok) {
    const parsed = schema.zod.safeParse(json);
    schemaOk = parsed.success;
    if (!parsed.success) {
      failures += 1;
      console.error(
        `  schema ${schema.name} FAILED for ${file}: ${parsed.error.issues[0]?.message} at ${parsed.error.issues[0]?.path.join('.')}`,
      );
    }
  }
  const target = join(OUT, `${file}.json`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(json, null, 2)}\n`);
  manifest.push({
    file: `${file}.json`,
    method,
    path,
    query: q,
    body: opts.body,
    auth: opts.auth !== false,
    status: res.status,
    schema: schema?.name ?? null,
    schemaOk,
  });
  console.log(`${String(res.status).padEnd(4)} ${file}`);
  return json;
}

const S = <T extends z.ZodType>(name: string, zod: T) => ({ name, zod });

async function main() {
  console.log(`Recording fixtures from ${BASE} into ${OUT}`);
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const start30 = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 30);
  const F = { finishedAfter: engineDate(start30), finishedBefore: engineDate(new Date(end.getTime() - 1)) };
  const St = { startedAfter: engineDate(start30), startedBefore: engineDate(new Date(end.getTime() - 1)) };

  await record('version/default', '/version', {}, S('versionSchema', versionSchema));
  await record('errors/unauthorized', '/version', {}, null, { auth: false });
  await record('errors/bad-date', '/history/process-instance/count', {
    startedAfter: '2026-11-14T00:00:00Z',
  });
  await record('errors/missing-sort-order', '/history/process-instance', {
    sortBy: 'startTime',
    maxResults: 1,
  });

  const defs = (await record(
    'process-definition/latest',
    '/process-definition',
    { latestVersion: true },
    S('processDefinitionListSchema', processDefinitionListSchema),
  )) as Array<{ id: string; key: string }>;
  await record(
    'process-definition/all-versions',
    '/process-definition',
    { sortBy: 'version', sortOrder: 'desc', maxResults: 1000 },
    S('processDefinitionListSchema', processDefinitionListSchema),
  );
  for (const d of defs) {
    await record(
      `process-definition-xml/${d.key}`,
      `/process-definition/${encodeURIComponent(d.id)}/xml`,
      {},
      S('processDefinitionXmlSchema', processDefinitionXmlSchema),
    );
  }

  // Counts
  const C = S('countSchema', countSchema);
  await record('history-process-instance-count/all', '/history/process-instance/count', {}, C);
  await record('history-process-instance-count/started-30d', '/history/process-instance/count', St, C);
  for (const key of ['order-fulfillment', 'loan-approval', 'invoice-approval']) {
    const P = { processDefinitionKey: key, ...F };
    await record(
      `history-process-instance-count/${key}-finished-30d`,
      '/history/process-instance/count',
      { ...P, finished: true },
      C,
    );
    await record(
      `history-process-instance-count/${key}-completed-30d`,
      '/history/process-instance/count',
      { ...P, completed: true },
      C,
    );
    await record(
      `history-process-instance-count/${key}-completed-with-incidents-30d`,
      '/history/process-instance/count',
      { ...P, completed: true, withIncidents: true },
      C,
    );
  }
  await record(
    'history-process-instance-count/loan-rejected-30d',
    '/history/process-instance/count',
    {
      processDefinitionKey: 'loan-approval',
      ...F,
      completed: true,
      executedActivityIdIn: 'EndEvent_Rejected',
    },
    C,
  );
  await record(
    'history-process-instance-count/stuck',
    '/history/process-instance/count',
    { unfinished: true, incidentStatus: 'open' },
    C,
  );
  await record('history-incident-count/open', '/history/incident/count', { open: true }, C);

  // Lists
  const L = S('historicProcessInstanceListSchema', historicProcessInstanceListSchema);
  const finished = (await record(
    'history-process-instance/loan-finished-page',
    '/history/process-instance',
    {
      processDefinitionKey: 'loan-approval',
      ...F,
      finished: true,
      sortBy: 'endTime',
      sortOrder: 'desc',
      firstResult: 0,
      maxResults: 10,
    },
    L,
  )) as Array<{ id: string }>;
  const stuck = (await record(
    'history-process-instance/stuck',
    '/history/process-instance',
    { unfinished: true, incidentStatus: 'open', sortBy: 'startTime', sortOrder: 'desc', maxResults: 25 },
    L,
  )) as Array<{ id: string }>;
  await record(
    'history-process-instance/running-page',
    '/history/process-instance',
    { unfinished: true, sortBy: 'startTime', sortOrder: 'desc', maxResults: 10 },
    L,
  );
  await record(
    'history-process-instance/terminated',
    '/history/process-instance',
    { externallyTerminated: true, sortBy: 'endTime', sortOrder: 'desc', maxResults: 5 },
    L,
  );
  await record(
    'history-process-instance/post-not-in',
    '/history/process-instance',
    { firstResult: 0, maxResults: 5 },
    L,
    {
      method: 'POST',
      body: {
        processDefinitionKey: 'order-fulfillment',
        ...F,
        completed: true,
        processInstanceIdNotIn: stuck.map((s) => s.id),
        sorting: [{ sortBy: 'duration', sortOrder: 'desc' }],
      },
    },
  );
  if (finished[0]) {
    await record(
      'history-process-instance/by-id',
      `/history/process-instance/${finished[0].id}`,
      {},
      S('historicProcessInstanceSchema', historicProcessInstanceSchema),
    );
    await record(
      'history-process-instance/page-error-ends',
      '/history/process-instance',
      {
        processInstanceIds: finished.map((f) => f.id).join(','),
        completed: true,
        executedActivityIdIn: 'EndEvent_Rejected',
        maxResults: 10,
      },
      L,
    );
  }

  // Instance detail
  const A = S('historicActivityInstanceListSchema', historicActivityInstanceListSchema);
  const I = S('historicIncidentListSchema', historicIncidentListSchema);
  const V = S('historicVariableInstanceListSchema', historicVariableInstanceListSchema);
  if (stuck[0]) {
    await record(
      'history-activity-instance/stuck-instance',
      '/history/activity-instance',
      { processInstanceId: stuck[0].id, sortBy: 'startTime', sortOrder: 'asc' },
      A,
    );
    await record(
      'history-incident/stuck-instance',
      '/history/incident',
      { processInstanceId: stuck[0].id },
      I,
    );
    await record(
      'history-variable-instance/stuck-instance',
      '/history/variable-instance',
      { processInstanceId: stuck[0].id, deserializeValues: false },
      V,
    );
  }
  if (finished[0]) {
    await record(
      'history-activity-instance/finished-instance',
      '/history/activity-instance',
      { processInstanceId: finished[0].id, sortBy: 'startTime', sortOrder: 'asc' },
      A,
    );
    await record(
      'history-variable-instance/finished-instance',
      '/history/variable-instance',
      { processInstanceId: finished[0].id, deserializeValues: false },
      V,
    );
  }
  const loanDef = defs.find((d) => d.key === 'loan-approval');
  if (loanDef) {
    await record(
      'history-activity-instance/loan-definition-page',
      '/history/activity-instance',
      {
        processDefinitionId: loanDef.id,
        finished: true,
        ...F,
        sortBy: 'activityInstanceId',
        sortOrder: 'asc',
        firstResult: 0,
        maxResults: 50,
      },
      A,
    );
    await record(
      'history-activity-instance-count/loan-definition-30d',
      '/history/activity-instance/count',
      { processDefinitionId: loanDef.id, finished: true, ...F },
      C,
    );
  }
  await record(
    'history-incident/open',
    '/history/incident',
    { open: true, sortBy: 'createTime', sortOrder: 'desc', maxResults: 25 },
    I,
  );

  // Duration report
  const R = S('durationReportSchema', durationReportSchema);
  await record(
    'history-process-instance-report/duration-month',
    '/history/process-instance/report',
    { reportType: 'duration', periodUnit: 'month' },
    R,
  );
  await record(
    'history-process-instance-report/duration-month-loan',
    '/history/process-instance/report',
    { reportType: 'duration', periodUnit: 'month', processDefinitionKeyIn: 'loan-approval', ...St },
    R,
  );
  await record(
    'history-process-instance-report/duration-quarter',
    '/history/process-instance/report',
    { reportType: 'duration', periodUnit: 'quarter' },
    R,
  );
  await record('errors/report-week', '/history/process-instance/report', {
    reportType: 'duration',
    periodUnit: 'week',
  });

  writeFileSync(
    join(OUT, 'manifest.json'),
    `${JSON.stringify({ recordedAt: new Date().toISOString(), engine: BASE, timezoneOffsetMinutes: -now.getTimezoneOffset(), entries: manifest }, null, 2)}\n`,
  );
  console.log(`\n${manifest.length} fixtures written, ${failures} schema failure(s).`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  console.error('Is the engine running? Start it with "make seed" (or "make engine").');
  process.exitCode = 1;
});
