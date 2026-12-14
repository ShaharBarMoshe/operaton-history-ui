/** P5.I1: the API client against the real engine on localhost. */
import { describe, expect, it } from 'vitest';
import { AUTH_HEADERS, ENGINE_REST, rest } from '@/test/it/engine';
import { createEngineClient } from './client';
import { EngineApiError } from './errors';
import { countSchema, processDefinitionListSchema, processDefinitionXmlSchema, versionSchema } from './schemas';

const client = createEngineClient({ baseUrl: ENGINE_REST, headers: AUTH_HEADERS });

describe('engine client vs the real engine', () => {
  it('GET /version succeeds', async () => {
    const v = await client.get('/version', undefined, versionSchema);
    expect(v.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('GET /process-definition?latestVersion=true returns the 3 process keys and parses', async () => {
    const defs = await client.get('/process-definition', { latestVersion: true }, processDefinitionListSchema);
    expect(defs.map((d) => d.key).sort()).toEqual(['invoice-approval', 'loan-approval', 'order-fulfillment']);
    // the raw response parses too (not only what the client returned)
    expect(processDefinitionListSchema.safeParse(await rest('/process-definition', { latestVersion: true })).success).toBe(true);
    const xml = await client.get(`/process-definition/${encodeURIComponent(defs[0]!.id)}/xml`, undefined, processDefinitionXmlSchema);
    expect(xml.bpmn20Xml).toContain('<bpmn:definitions');
  });

  it('dates the client encodes are accepted and actually filter (count differs from unfiltered)', async () => {
    const all = await client.get('/history/process-instance/count', {}, countSchema);
    const since = new Date(Date.now() - 7 * 86_400_000);
    const recent = await client.get('/history/process-instance/count', { startedAfter: since }, countSchema);
    expect(recent.count).toBeGreaterThan(0);
    expect(recent.count).toBeLessThan(all.count);
  });

  it('unknown credentials -> EngineApiError{status:401, kind:auth}', async () => {
    // Never send a wrong password for demo: the engine throttles logins after a failure and would lock
    // demo for a few seconds for everyone using the shared engine. An unknown user is safe.
    const bad = createEngineClient({ baseUrl: ENGINE_REST, headers: { Authorization: `Basic ${Buffer.from('no-such-user:x').toString('base64')}` } });
    const err = await bad.get('/version', undefined, versionSchema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineApiError);
    expect(err).toMatchObject({ status: 401, kind: 'auth' });
  });

  it('an engine 400 keeps its type and message', async () => {
    await expect(
      client.get('/history/process-instance', { sortBy: 'startTime', maxResults: 1 }, processDefinitionListSchema),
    ).rejects.toMatchObject({ status: 400, kind: 'http', type: 'InvalidRequestException', message: expect.stringMatching(/sortOrder/) });
  });

  it('an unreachable engine -> kind unreachable', async () => {
    const dead = createEngineClient({ baseUrl: 'http://127.0.0.1:65530/engine-rest' });
    await expect(dead.get('/version', undefined, versionSchema)).rejects.toMatchObject({ kind: 'unreachable', status: 0 });
  });
});
