/**
 * P6.I3: contract drift check. Re-records the fixtures from the live engine into a temp dir and checks
 * that every response still parses with the app's schemas and that the set of fixtures is unchanged.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as schemas from '@/api/schemas';
import { manifest as committed, type Manifest } from './fixtures';
import { ENGINE_URL } from './it/engine';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../..', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'pi-fixtures-'));

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('record-fixtures re-run', () => {
  it('records every fixture again and they all parse (exit code 0, no schema failures)', async () => {
    const { stdout } = await run(process.execPath, ['--import', 'tsx', 'scripts/record-fixtures.ts', '--out', out], {
      cwd: root,
      env: { ...process.env, ENGINE_URL },
      timeout: 120_000,
    });
    expect(stdout).toMatch(/fixtures written, 0 schema failure\(s\)/);

    const fresh = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as Manifest;
    // same requests as the committed set
    expect(fresh.entries.map((e) => e.file).sort()).toEqual(committed.entries.map((e) => e.file).sort());
    expect(fresh.entries.map((e) => `${e.file} ${e.status}`).sort()).toEqual(
      committed.entries.map((e) => `${e.file} ${e.status}`).sort(),
    );

    // and parse them here too, independently of the script's own check
    const byName = schemas as unknown as Record<string, z.ZodType>;
    for (const e of fresh.entries.filter((x) => x.schema)) {
      const body = JSON.parse(readFileSync(join(out, e.file), 'utf8')) as unknown;
      const parsed = byName[e.schema!]!.safeParse(body);
      expect(parsed.success, `${e.file} vs ${e.schema}`).toBe(true);
      expect(e.schemaOk).toBe(true);
    }
  });
});
