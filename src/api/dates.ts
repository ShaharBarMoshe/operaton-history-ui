import { format, isValid, parseISO } from 'date-fns';

/** Engine date format: yyyy-MM-dd'T'HH:mm:ss.SSSZ, e.g. 2026-12-14T10:00:00.000+0200. */
export const ENGINE_DATE_PATTERN = "yyyy-MM-dd'T'HH:mm:ss.SSSxx";

/** Format a Date for an engine query parameter, in the browser's local offset. */
export function toEngineDate(date: Date): string {
  return format(date, ENGINE_DATE_PATTERN);
}

/**
 * Parse an engine timestamp. The engine returns `+0200` offsets (no colon), which `Date.parse` rejects
 * in some engines, so normalise to ISO 8601 first.
 */
export function parseEngineDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalised = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const d = parseISO(normalised);
  return isValid(d) ? d : null;
}
