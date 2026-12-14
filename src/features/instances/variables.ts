/** Variable value rendering (pure, P9.4). */

export const MAX_INLINE_CHARS = 120;

export interface RenderedVariable {
  kind: 'null' | 'string' | 'number' | 'boolean' | 'date' | 'json' | 'object' | 'bytes' | 'unknown';
  /** Short single-line form for the table cell. */
  short: string;
  /** Full form (pretty-printed JSON when applicable), shown on demand. */
  full: string;
  truncated: boolean;
}

function truncate(s: string, max = MAX_INLINE_CHARS): { short: string; truncated: boolean } {
  const oneLine = s.replace(/\s+/g, ' ');
  return oneLine.length > max
    ? { short: `${oneLine.slice(0, max - 1)}…`, truncated: true }
    : { short: oneLine, truncated: false };
}

function tryPrettyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/**
 * Render an engine variable. `type` is the engine value type (String, Integer, Long, Double, Boolean,
 * Date, Json, Object, Bytes, File, Null). Object values arrive serialised (deserializeValues=false).
 */
export function renderVariable(
  type: string | null | undefined,
  value: unknown,
  valueInfo?: Record<string, unknown> | null,
): RenderedVariable {
  const t = (type ?? '').toLowerCase();
  if (value === null || value === undefined || t === 'null') {
    return { kind: 'null', short: 'null', full: 'null', truncated: false };
  }
  if (t === 'bytes' || t === 'file') {
    const name = typeof valueInfo?.filename === 'string' ? valueInfo.filename : null;
    const text = name ? `${t === 'file' ? 'File' : 'Binary'}: ${name}` : 'Binary value';
    return { kind: 'bytes', short: text, full: text, truncated: false };
  }
  if (typeof value === 'number' || ['integer', 'long', 'double', 'short'].includes(t)) {
    const s = String(value);
    return { kind: 'number', short: s, full: s, truncated: false };
  }
  if (typeof value === 'boolean' || t === 'boolean') {
    const s = String(value);
    return { kind: 'boolean', short: s, full: s, truncated: false };
  }
  if (t === 'date') {
    const s = String(value);
    return { kind: 'date', short: s, full: s, truncated: false };
  }
  if (t === 'json' || t === 'object' || typeof value === 'object') {
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    const pretty = tryPrettyJson(raw);
    const full = pretty ?? raw;
    const { short, truncated } = truncate(pretty ? JSON.stringify(JSON.parse(raw)) : raw);
    const serialization =
      typeof valueInfo?.serializationDataFormat === 'string' ? valueInfo.serializationDataFormat : null;
    const kind = t === 'json' || pretty ? 'json' : 'object';
    return {
      kind,
      short,
      full: serialization && !pretty ? `${full}\n\n(${serialization})` : full,
      truncated: truncated || full.includes('\n'),
    };
  }
  if (typeof value === 'string') {
    const { short, truncated } = truncate(value);
    return { kind: 'string', short, full: value, truncated };
  }
  const s = String(value);
  return { kind: 'unknown', short: truncate(s).short, full: s, truncated: truncate(s).truncated };
}
