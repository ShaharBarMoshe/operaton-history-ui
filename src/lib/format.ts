/** Display formatting (pure). */
import { format } from 'date-fns';

const countFmt = new Intl.NumberFormat('en-US');
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const pctFmt = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const signedPctFmt = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
});

export function formatCount(n: number | null | undefined): string {
  return n === null || n === undefined ? '–' : countFmt.format(n);
}

/** Full under 10,000, compact above (stat tiles, axis ticks). */
export function formatCompact(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–';
  return Math.abs(n) < 10_000 ? countFmt.format(n) : compactFmt.format(n);
}

export function formatPercent(r: number | null | undefined): string {
  return r === null || r === undefined || Number.isNaN(r) ? '–' : pctFmt.format(r);
}

export function formatSignedPercent(r: number | null | undefined): string {
  return r === null || r === undefined || Number.isNaN(r) ? '–' : signedPctFmt.format(r);
}

const UNITS: ReadonlyArray<[label: string, ms: number]> = [
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['m', 60_000],
  ['s', 1000],
];

/**
 * Human duration with the two most significant units: 950 ms, 4.2 s, 3m 20s, 2h 5m, 3d 4h.
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '–';
  if (ms < 0) return `-${formatDuration(-ms)}`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const idx = UNITS.findIndex(([, size]) => ms >= size);
  const [label, size] = UNITS[idx]!;
  const major = Math.floor(ms / size);
  const next = UNITS[idx + 1];
  if (!next) return `${major}${label}`;
  const minor = Math.floor((ms - major * size) / next[1]);
  return minor > 0 ? `${major}${label} ${minor}${next[0]}` : `${major}${label}`;
}

/** Axis ticks for duration scales: pick one unit for the whole axis. */
export function durationAxisUnit(maxMs: number): { unit: string; size: number } {
  if (maxMs >= 2 * 86_400_000) return { unit: 'd', size: 86_400_000 };
  if (maxMs >= 2 * 3_600_000) return { unit: 'h', size: 3_600_000 };
  if (maxMs >= 2 * 60_000) return { unit: 'min', size: 60_000 };
  if (maxMs >= 2000) return { unit: 's', size: 1000 };
  return { unit: 'ms', size: 1 };
}

export function formatDateTime(d: Date | null | undefined): string {
  return d ? format(d, 'd MMM yyyy, HH:mm:ss') : '–';
}

export function formatDateShort(d: Date | null | undefined): string {
  return d ? format(d, 'd MMM, HH:mm') : '–';
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
