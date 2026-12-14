/** P5.U2: every recorded fixture parses with the schema its manifest entry names. */
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { allFixtureFiles, fixture, manifest } from '@/test/fixtures';
import * as schemas from './schemas';

const byName: Record<string, z.ZodType> = {
  versionSchema: schemas.versionSchema,
  countSchema: schemas.countSchema,
  processDefinitionListSchema: schemas.processDefinitionListSchema,
  processDefinitionXmlSchema: schemas.processDefinitionXmlSchema,
  historicProcessInstanceListSchema: schemas.historicProcessInstanceListSchema,
  historicProcessInstanceSchema: schemas.historicProcessInstanceSchema,
  historicActivityInstanceListSchema: schemas.historicActivityInstanceListSchema,
  historicIncidentListSchema: schemas.historicIncidentListSchema,
  historicVariableInstanceListSchema: schemas.historicVariableInstanceListSchema,
  durationReportSchema: schemas.durationReportSchema,
};

const ok = manifest.entries.filter((e) => e.status === 200);
const errors = manifest.entries.filter((e) => e.status !== 200);

describe('recorded fixtures', () => {
  it('manifest lists every fixture file and nothing else', () => {
    expect(manifest.entries.map((e) => e.file).sort()).toEqual(allFixtureFiles().sort());
    expect(ok.length).toBeGreaterThan(30);
  });

  it.each(ok.map((e) => [e.file, e.schema] as const))('%s parses with %s', (file, schemaName) => {
    expect(schemaName, 'every 200 response names its schema').toBeTruthy();
    const schema = byName[schemaName!];
    expect(schema, `schema ${schemaName} is known`).toBeDefined();
    const result = schema!.safeParse(fixture(file));
    expect(result.success, result.success ? '' : JSON.stringify(result.error.issues[0])).toBe(true);
  });

  it.each(errors.map((e) => [e.file, e.status] as const))('error fixture %s (HTTP %s) has the engine error shape', (file, status) => {
    const body = fixture<{ type?: string; message?: string } | null>(file);
    if (status === 401) {
      // 401 from the engine's auth filter has an empty body.
      expect(body).toBeNull();
    } else {
      expect(body).toMatchObject({ type: 'InvalidRequestException', message: expect.any(String) });
    }
  });

  it('process instances carry no endActivityId (the REST DTO lacks it)', () => {
    const rows = fixture<Array<Record<string, unknown>>>('history-process-instance/loan-finished-page.json');
    expect(rows.every((r) => !('endActivityId' in r))).toBe(true);
  });

  it('duration report rows are month buckets without a year', () => {
    const rows = schemas.durationReportSchema.parse(fixture('history-process-instance-report/duration-month.json'));
    expect(rows.every((r) => r.periodUnit === 'MONTH' && r.period >= 1 && r.period <= 12)).toBe(true);
  });

  it('rejects a response that breaks the contract', () => {
    expect(schemas.countSchema.safeParse({ count: -1 }).success).toBe(false);
    expect(schemas.historicProcessInstanceSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(schemas.durationReportSchema.safeParse([{ period: 1, periodUnit: 'WEEK', minimum: 0, maximum: 0, average: 0 }]).success).toBe(false);
  });
});
