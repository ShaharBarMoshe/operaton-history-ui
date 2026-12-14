/** P5.U1: engine client: query encoding, schema errors, auth errors, abort. */
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fixture, TEST_ENGINE } from '@/test/fixtures';
import { server } from '@/test/msw/server';
import { buildQuery, createEngineClient } from './client';
import { parseEngineDate, toEngineDate } from './dates';
import { describeError, EngineApiError, kindForStatus } from './errors';
import { countSchema, versionSchema } from './schemas';

const client = createEngineClient({ baseUrl: TEST_ENGINE });

/** Capture the raw URL of the next request to `path`. */
function captureUrl(path: string, response: object = { count: 1 }) {
  const seen: string[] = [];
  server.use(
    http.get(`${TEST_ENGINE}${path}`, ({ request }) => {
      seen.push(request.url);
      return HttpResponse.json(response);
    }),
  );
  return seen;
}

describe('buildQuery', () => {
  it('formats dates in the engine pattern with a numeric offset and encodes + as %2B', () => {
    const d = new Date('2026-11-14T00:00:00.000+02:00');
    expect(toEngineDate(d)).toBe('2026-11-14T00:00:00.000+0200');
    expect(buildQuery({ startedAfter: d })).toBe('startedAfter=2026-11-14T00%3A00%3A00.000%2B0200');
  });

  it('uses the local summer offset (+0300) on dates in Israeli summer time', () => {
    expect(toEngineDate(new Date('2026-07-01T09:30:15.123Z'))).toBe('2026-07-01T12:30:15.123+0300');
  });

  it('joins arrays with commas, drops null / undefined / empty arrays, keeps order', () => {
    expect(
      buildQuery({
        processDefinitionKeyIn: ['a', 'b'],
        empty: [],
        nothing: undefined,
        none: null,
        finished: true,
        maxResults: 10,
      }),
    ).toBe('processDefinitionKeyIn=a%2Cb&finished=true&maxResults=10');
    expect(buildQuery()).toBe('');
  });

  it('round-trips engine dates through parseEngineDate', () => {
    const s = '2026-12-13T18:22:49.631+0200';
    expect(toEngineDate(parseEngineDate(s)!)).toBe(s);
    expect(parseEngineDate(null)).toBeNull();
    expect(parseEngineDate('not a date')).toBeNull();
  });
});

describe('createEngineClient', () => {
  it('sends the date exactly as the engine expects on the wire', async () => {
    const seen = captureUrl('/history/process-instance/count');
    const res = await client.get(
      '/history/process-instance/count',
      { startedAfter: new Date('2026-11-15T00:00:00.000+02:00'), startedBefore: new Date('2026-12-14T23:59:59.999+02:00') },
      countSchema,
    );
    expect(res).toEqual({ count: 1 });
    expect(seen[0]).toBe(
      `${TEST_ENGINE}/history/process-instance/count?startedAfter=2026-11-15T00%3A00%3A00.000%2B0200&startedBefore=2026-12-14T23%3A59%3A59.999%2B0200`,
    );
    // The engine decodes the query; the decoded value is the documented format.
    expect(new URL(seen[0]!).searchParams.get('startedAfter')).toBe('2026-11-15T00:00:00.000+0200');
  });

  it('parses a recorded response with the zod schema', async () => {
    await expect(client.get('/version', undefined, versionSchema)).resolves.toEqual(
      fixture('version/default.json'),
    );
  });

  it('turns a schema mismatch into a typed parse error', async () => {
    server.use(http.get(`${TEST_ENGINE}/history/process-instance/count`, () => HttpResponse.json({ count: 'many' })));
    const err = await client.get('/history/process-instance/count', {}, countSchema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineApiError);
    expect(err).toMatchObject({ kind: 'parse', type: 'SchemaError', status: 200, path: '/history/process-instance/count' });
    expect((err as Error).message).toMatch(/count/);
  });

  it('turns invalid JSON into a typed parse error', async () => {
    server.use(http.get(`${TEST_ENGINE}/version`, () => new HttpResponse('<html>', { status: 200 })));
    await expect(client.get('/version', undefined, versionSchema)).rejects.toMatchObject({
      kind: 'parse',
      type: 'ParseError',
    });
  });

  it('maps the recorded 401 (empty body) to EngineApiError{status:401, kind:auth}', async () => {
    server.use(http.get(`${TEST_ENGINE}/version`, () => new HttpResponse(null, { status: 401, statusText: 'Unauthorized' })));
    const err = await client.get('/version', undefined, versionSchema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineApiError);
    expect(err).toMatchObject({ status: 401, kind: 'auth', type: 'Unauthorized' });
    expect(describeError(err).title).toMatch(/credentials/);
  });

  it('keeps the engine type and message of a 400 (recorded bad-date fixture)', async () => {
    const body = fixture<{ type: string; message: string }>('errors/bad-date.json');
    server.use(http.get(`${TEST_ENGINE}/history/process-instance/count`, () => HttpResponse.json(body, { status: 400 })));
    await expect(client.get('/history/process-instance/count', {}, countSchema)).rejects.toMatchObject({
      status: 400,
      kind: 'http',
      type: 'InvalidRequestException',
      message: body.message,
    });
  });

  it('classifies a proxy 502 without engine body as unreachable, an engine 500 as http', async () => {
    server.use(http.get(`${TEST_ENGINE}/version`, () => new HttpResponse('', { status: 502 })));
    await expect(client.get('/version', undefined, versionSchema)).rejects.toMatchObject({ kind: 'unreachable', status: 502 });
    server.use(
      http.get(`${TEST_ENGINE}/version`, () =>
        HttpResponse.json({ type: 'ProcessEngineException', message: 'boom' }, { status: 500 }),
      ),
    );
    await expect(client.get('/version', undefined, versionSchema)).rejects.toMatchObject({ kind: 'http', status: 500 });
    expect(kindForStatus(403, true)).toBe('auth');
    expect(kindForStatus(404, true)).toBe('http');
  });

  it('maps a network failure to kind unreachable', async () => {
    server.use(http.get(`${TEST_ENGINE}/version`, () => HttpResponse.error()));
    await expect(client.get('/version', undefined, versionSchema)).rejects.toMatchObject({
      kind: 'unreachable',
      status: 0,
      type: 'NetworkError',
    });
  });

  it('aborts an in-flight request with an aborted EngineApiError', async () => {
    server.use(
      http.get(`${TEST_ENGINE}/version`, async () => {
        await delay('infinite');
        return HttpResponse.json({ version: 'never' });
      }),
    );
    const ac = new AbortController();
    const pending = client.get('/version', undefined, versionSchema, { signal: ac.signal });
    ac.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted', status: 0, type: 'AbortError' });
  });

  it('does not start a queued request whose signal is already aborted', async () => {
    let calls = 0;
    server.use(
      http.get(`${TEST_ENGINE}/version`, () => {
        calls += 1;
        return HttpResponse.json({ version: 'x' });
      }),
    );
    const ac = new AbortController();
    ac.abort();
    const queued = createEngineClient({ baseUrl: TEST_ENGINE, schedule: (task) => Promise.resolve().then(task) });
    await expect(queued.get('/version', undefined, versionSchema, { signal: ac.signal })).rejects.toMatchObject({
      kind: 'aborted',
    });
    expect(calls).toBe(0);
  });

  it('posts JSON bodies with query params and custom headers', async () => {
    let seen: { url: string; body: unknown; auth: string | null; type: string | null } | undefined;
    server.use(
      http.post(`${TEST_ENGINE}/history/process-instance`, async ({ request }) => {
        seen = {
          url: request.url,
          body: await request.json(),
          auth: request.headers.get('authorization'),
          type: request.headers.get('content-type'),
        };
        return HttpResponse.json([]);
      }),
    );
    const c = createEngineClient({ baseUrl: `${TEST_ENGINE}/`, headers: { Authorization: 'Basic x' } });
    await c.post('/history/process-instance', { processInstanceIds: ['a'] }, z.array(z.unknown()), {
      params: { firstResult: 0, maxResults: 5 },
    });
    expect(seen).toEqual({
      url: `${TEST_ENGINE}/history/process-instance?firstResult=0&maxResults=5`,
      body: { processInstanceIds: ['a'] },
      auth: 'Basic x',
      type: 'application/json',
    });
  });
});
