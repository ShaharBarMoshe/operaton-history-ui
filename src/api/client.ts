import type { z } from 'zod';
import { ENGINE_REST_BASE } from '@/config/env';
import { toEngineDate } from './dates';
import { EngineApiError, kindForStatus } from './errors';

export type QueryValue = string | number | boolean | Date | null | undefined | readonly (string | number)[];
export type QueryParams = Readonly<Record<string, QueryValue>>;

/**
 * Build an engine query string. Dates use the engine format with offset (`+0200`); URLSearchParams
 * percent-encodes `+` as `%2B`, so the offset survives. Arrays become comma lists (`processDefinitionKeyIn`).
 * `undefined`, `null` and empty arrays are dropped. Keys keep insertion order.
 */
export function buildQuery(params: QueryParams = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      search.append(key, value.join(','));
    } else if (value instanceof Date) {
      search.append(key, toEngineDate(value));
    } else {
      search.append(key, String(value));
    }
  }
  return search.toString();
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface EngineClient {
  readonly baseUrl: string;
  get<S extends z.ZodType>(
    path: string,
    params: QueryParams | undefined,
    schema: S,
    opts?: RequestOptions,
  ): Promise<z.output<S>>;
  post<S extends z.ZodType>(
    path: string,
    body: unknown,
    schema: S,
    opts?: RequestOptions & { params?: QueryParams },
  ): Promise<z.output<S>>;
  /** Raw text (BPMN XML endpoints return JSON with a string field, but this keeps the door open). */
  getText(path: string, params?: QueryParams, opts?: RequestOptions): Promise<string>;
}

export interface EngineClientOptions {
  /** `/engine-rest` in the browser (Vite proxy), an absolute URL in Node scripts and integration tests. */
  baseUrl?: string;
  /** Injectable for tests (MSW, stubs). Defaults to the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Extra headers, e.g. Authorization when calling the engine directly from Node. */
  headers?: Readonly<Record<string, string>>;
  /** Wraps every request, e.g. a concurrency limiter. */
  schedule?: <T>(task: () => Promise<T>) => Promise<T>;
}

interface EngineErrorBody {
  type?: string;
  message?: string;
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException
    ? e.name === 'AbortError'
    : (e as { name?: string })?.name === 'AbortError';
}

export function createEngineClient(options: EngineClientOptions = {}): EngineClient {
  const baseUrl = (options.baseUrl ?? ENGINE_REST_BASE).replace(/\/$/, '');
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const schedule = options.schedule ?? (<T>(task: () => Promise<T>) => task());

  async function request(
    method: 'GET' | 'POST',
    path: string,
    params: QueryParams | undefined,
    body: unknown,
    accept: string,
    signal?: AbortSignal,
  ): Promise<Response> {
    const qs = buildQuery(params);
    const url = `${baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const headers: Record<string, string> = { Accept: accept, ...options.headers };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await schedule(() => {
        // Do not start a queued request whose caller already gave up.
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return doFetch(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal,
        });
      });
    } catch (e) {
      if (isAbort(e)) {
        throw new EngineApiError({
          status: 0,
          type: 'AbortError',
          message: 'Request aborted',
          kind: 'aborted',
          path,
        });
      }
      throw new EngineApiError({
        status: 0,
        type: 'NetworkError',
        message: e instanceof Error ? e.message : 'Network request failed',
        kind: 'unreachable',
        path,
      });
    }

    if (!res.ok) {
      let parsed: EngineErrorBody | undefined;
      let text = '';
      try {
        text = await res.text();
        parsed = text ? (JSON.parse(text) as EngineErrorBody) : undefined;
      } catch {
        parsed = undefined;
      }
      const looksLikeEngine = Boolean(parsed && (parsed.type || parsed.message));
      throw new EngineApiError({
        status: res.status,
        type: parsed?.type ?? (res.statusText || 'HttpError'),
        message: parsed?.message ?? (text.slice(0, 200) || `HTTP ${res.status}`),
        kind: kindForStatus(res.status, looksLikeEngine),
        path,
      });
    }
    return res;
  }

  async function parseJson<S extends z.ZodType>(
    res: Response,
    schema: S,
    path: string,
  ): Promise<z.output<S>> {
    let json: unknown;
    try {
      json = await res.json();
    } catch (e) {
      throw new EngineApiError({
        status: res.status,
        type: 'ParseError',
        message: e instanceof Error ? e.message : 'Invalid JSON',
        kind: 'parse',
        path,
      });
    }
    const result = schema.safeParse(json);
    if (!result.success) {
      const issue = result.error.issues[0];
      const where = issue?.path.length ? ` at ${issue.path.join('.')}` : '';
      throw new EngineApiError({
        status: res.status,
        type: 'SchemaError',
        message: `${issue?.message ?? 'Schema mismatch'}${where}`,
        kind: 'parse',
        path,
      });
    }
    return result.data;
  }

  return {
    baseUrl,
    async get(path, params, schema, opts) {
      const res = await request('GET', path, params, undefined, 'application/json', opts?.signal);
      return parseJson(res, schema, path);
    },
    async post(path, body, schema, opts) {
      const res = await request('POST', path, opts?.params, body, 'application/json', opts?.signal);
      return parseJson(res, schema, path);
    },
    async getText(path, params, opts) {
      const res = await request('GET', path, params, undefined, '*/*', opts?.signal);
      return res.text();
    },
  };
}
