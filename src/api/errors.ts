export type EngineErrorKind =
  /** The engine (or the dev proxy target) could not be reached. */
  | 'unreachable'
  /** 401 / 403: credentials missing or wrong. */
  | 'auth'
  /** The engine answered with another non-2xx status. */
  | 'http'
  /** The response did not match the expected zod schema. */
  | 'parse'
  | 'aborted';

/** Typed error for every failed engine call (P5.4). */
export class EngineApiError extends Error {
  readonly status: number;
  readonly type: string;
  readonly kind: EngineErrorKind;
  readonly path: string;

  constructor(init: { status: number; type: string; message: string; kind: EngineErrorKind; path: string }) {
    super(init.message);
    this.name = 'EngineApiError';
    this.status = init.status;
    this.type = init.type;
    this.kind = init.kind;
    this.path = init.path;
  }
}

export function isEngineApiError(e: unknown): e is EngineApiError {
  return e instanceof EngineApiError;
}

/** Classify an HTTP status from the engine or the dev proxy. */
export function kindForStatus(status: number, bodyLooksLikeEngine: boolean): EngineErrorKind {
  if (status === 401 || status === 403) return 'auth';
  // The Vite proxy answers 500/502/503/504 without an engine JSON body when :8080 is down.
  if (status >= 500 && !bodyLooksLikeEngine) return 'unreachable';
  return 'http';
}

/** User-facing summary used by the error banner and inline error states (P10.5). */
export function describeError(e: unknown): {
  title: string;
  hint: string;
  kind: EngineErrorKind | 'unknown';
} {
  if (isEngineApiError(e)) {
    switch (e.kind) {
      case 'unreachable':
        return {
          kind: e.kind,
          title: 'The process engine is not reachable',
          hint: 'Start it with "make engine" (or "make seed" for demo data), then retry.',
        };
      case 'auth':
        return {
          kind: e.kind,
          title: 'The engine rejected the dashboard credentials',
          hint: 'Check ENGINE_USER and ENGINE_PASSWORD in dashboard/.env.local, then restart "npm run dev".',
        };
      case 'parse':
        return {
          kind: e.kind,
          title: 'The engine sent data in an unexpected shape',
          hint: `Response from ${e.path} did not match the expected schema. ${e.message}`,
        };
      case 'aborted':
        return { kind: e.kind, title: 'Request cancelled', hint: '' };
      default:
        return {
          kind: e.kind,
          title: `The engine returned an error (${e.status})`,
          hint: e.message,
        };
    }
  }
  return {
    kind: 'unknown',
    title: 'Something went wrong',
    hint: e instanceof Error ? e.message : String(e),
  };
}
