/**
 * Recorded engine fixtures (P1.4 / P6.7), loaded through Vite's import.meta.glob so tests need no fs.
 * `manifest.json` lists the request behind every file.
 */
import manifestJson from './fixtures/manifest.json';

export interface ManifestEntry {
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

export interface Manifest {
  recordedAt: string;
  engine: string;
  timezoneOffsetMinutes: number;
  entries: ManifestEntry[];
}

export const manifest = manifestJson as Manifest;

const modules = import.meta.glob<unknown>('./fixtures/**/*.json', { eager: true, import: 'default' });

/** Fixture body by manifest file name, e.g. `history-incident/open.json`. */
export function fixture<T = unknown>(file: string): T {
  const key = `./fixtures/${file}`;
  if (!(key in modules)) throw new Error(`No fixture ${file}`);
  // Deep copy: tests may mutate what they get.
  return structuredClone(modules[key]) as T;
}

export function allFixtureFiles(): string[] {
  return Object.keys(modules)
    .map((k) => k.replace('./fixtures/', ''))
    .filter((f) => f !== 'manifest.json');
}

/** Midday on the recording day in the recording zone: presets resolve to the recorded windows. */
export const FIXTURE_NOW = new Date('2026-12-14T12:00:00.000+02:00');

/** Base URL the unit tests give EngineRestMetricsSource (MSW intercepts it). */
export const TEST_ENGINE = 'http://engine.test/engine-rest';

/** Ids used across tests. */
export const IDS = {
  /** Finished loan instance (by-id fixture, has activity + variable fixtures). */
  finishedLoan: '70b91599-f753-11f1-b3a0-2a5e67559f69',
  /** Stuck order with an open payment incident (activity, incident, variable fixtures). */
  stuckOrder: '70ffe214-f753-11f1-b3a0-2a5e67559f69',
  loanDefinition: 'loan-approval:1:3c3999b5-f753-11f1-b3a0-2a5e67559f69',
  orderDefinition: 'order-fulfillment:1:3c3a0ee7-f753-11f1-b3a0-2a5e67559f69',
  invoiceDefinition: 'invoice-approval:1:3c3a35f9-f753-11f1-b3a0-2a5e67559f69',
} as const;
