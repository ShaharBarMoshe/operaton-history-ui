/** P9.U1: timeline ordering and duration formatting; P9.U2: variable rendering. */
import { describe, expect, it } from 'vitest';
import { formatCompact, formatDateTime, formatDuration, formatPercent, shortId } from '@/lib/format';
import { fixture, IDS } from '@/test/fixtures';
import { createTestSource } from '@/test/render';
import type { ActivityExecution } from '../metrics/MetricsSource';
import { buildTimeline, timelineExtent, typeRank } from './timeline';
import { MAX_INLINE_CHARS, renderVariable } from './variables';

const T0 = new Date('2026-12-01T10:00:00.000+02:00');
const at = (ms: number) => new Date(T0.getTime() + ms);

function act(id: string, type: string, start: number, end: number | null, activityId = id): ActivityExecution {
  return {
    id,
    activityId,
    activityName: activityId,
    activityType: type,
    startTime: at(start),
    endTime: end === null ? null : at(end),
    durationMs: end === null ? null : end - start,
    canceled: false,
    assignee: null,
    parentActivityInstanceId: null,
  };
}

describe('buildTimeline', () => {
  it('orders by start time, then start / other / end event on same-millisecond ties', () => {
    const entries = buildTimeline([
      act('end', 'noneEndEvent', 0, 0),
      act('later', 'userTask', 1000, null),
      act('start', 'startEvent', 0, 0),
    ]);
    expect(entries.map((e) => e.id)).toEqual(['start', 'end', 'later']);
  });

  it('keeps the engine order (occurrence) for other same-millisecond ties: task before the gateway after it', () => {
    // live order-fulfillment instance: Check stock and the gateway share a millisecond and an end time;
    // the gateway's id sorts first alphabetically, which must not matter
    const entries = buildTimeline([
      act('StartEvent_OrderReceived:1', 'startEvent', 0, 0),
      act('Task_CheckStock:2', 'serviceTask', 0, 0),
      act('Gateway_InStock:3', 'exclusiveGateway', 0, 0),
    ]);
    expect(entries.map((e) => e.id)).toEqual(['StartEvent_OrderReceived:1', 'Task_CheckStock:2', 'Gateway_InStock:3']);
    expect(typeRank('startEvent')).toBe(0);
    expect(typeRank('errorEndEvent')).toBe(2);
    expect(typeRank('userTask')).toBe(1);
  });

  it('computes offsets from the first start and spans; a running activity is measured to now', () => {
    const now = at(10_000);
    const entries = buildTimeline([act('start', 'startEvent', 0, 0), act('task', 'userTask', 2_000, null)], now);
    expect(entries.map((e) => [e.offsetMs, e.spanMs, e.running])).toEqual([
      [0, 0, false],
      [2_000, 8_000, true],
    ]);
    expect(timelineExtent(entries)).toBe(10_000);
    expect(timelineExtent([])).toBe(1);
  });

  it('orders the recorded history of a finished loan from start event to end event', async () => {
    const activities = await createTestSource().getInstanceActivities(IDS.finishedLoan);
    const entries = buildTimeline(activities);
    expect(entries[0]!.activityType).toBe('startEvent');
    expect(entries.at(-1)!.activityType).toMatch(/EndEvent$/);
    expect(entries).toHaveLength(fixture<unknown[]>('history-activity-instance/finished-instance.json').length);
    for (let i = 1; i < entries.length; i += 1) {
      expect(entries[i]!.startTime.getTime()).toBeGreaterThanOrEqual(entries[i - 1]!.startTime.getTime());
    }
  });
});

describe('formatting', () => {
  it.each([
    [null, '–'],
    [0, '0 ms'],
    [950, '950 ms'],
    [4_200, '4.2 s'],
    [42_000, '42 s'],
    [200_000, '3m 20s'],
    [3_600_000, '1h'],
    [7_500_000, '2h 5m'],
    [3 * 86_400_000 + 4 * 3_600_000, '3d 4h'],
    [-1500, '-1.5 s'],
  ])('formatDuration(%s) = %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });

  it('formats counts, percentages, dates and ids', () => {
    expect(formatCompact(9_999)).toBe('9,999');
    expect(formatCompact(12_345)).toBe('12.3K');
    expect(formatPercent(0.1234)).toBe('12.3%');
    expect(formatPercent(null)).toBe('–');
    expect(formatDateTime(T0)).toBe('1 Dec 2026, 10:00:00');
    expect(shortId('70b91599-f753-11f1-b3a0-2a5e67559f69')).toBe('70b91599…');
    expect(shortId('short')).toBe('short');
  });
});

describe('renderVariable', () => {
  it('strings: short values unchanged, long ones truncated to one line', () => {
    expect(renderVariable('String', 'success')).toEqual({ kind: 'string', short: 'success', full: 'success', truncated: false });
    const long = `line one\n${'x'.repeat(300)}`;
    const r = renderVariable('String', long);
    expect(r.kind).toBe('string');
    expect(r.truncated).toBe(true);
    expect(r.short).toHaveLength(MAX_INLINE_CHARS);
    expect(r.short.endsWith('…')).toBe(true);
    expect(r.short).not.toContain('\n');
    expect(r.full).toBe(long);
  });

  it('numbers and booleans', () => {
    expect(renderVariable('Double', 343.11)).toMatchObject({ kind: 'number', short: '343.11' });
    expect(renderVariable('Integer', 0)).toMatchObject({ kind: 'number', short: '0' });
    expect(renderVariable('Boolean', false)).toMatchObject({ kind: 'boolean', short: 'false' });
    expect(renderVariable('Date', '2026-12-01T10:00:00.000+0200')).toMatchObject({ kind: 'date' });
  });

  it('JSON: compact one-liner, pretty-printed full value', () => {
    const r = renderVariable('Json', '{"a":1,"b":[1,2]}');
    expect(r).toEqual({ kind: 'json', short: '{"a":1,"b":[1,2]}', full: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}', truncated: true });
    const big = renderVariable('Json', JSON.stringify({ items: Array.from({ length: 50 }, (_, i) => ({ i })) }));
    expect(big.short.length).toBe(MAX_INLINE_CHARS);
  });

  it('objects: serialised values, with the serialisation format when not JSON', () => {
    const r = renderVariable('Object', 'rO0ABXNy', { objectTypeName: 'java.util.ArrayList', serializationDataFormat: 'application/x-java-serialized-object' });
    expect(r.kind).toBe('object');
    expect(r.full).toContain('(application/x-java-serialized-object)');
    expect(renderVariable(null, { a: 1 })).toMatchObject({ kind: 'json', short: '{"a":1}' });
  });

  it('null, bytes and files', () => {
    expect(renderVariable('Null', null)).toMatchObject({ kind: 'null', short: 'null' });
    expect(renderVariable('String', undefined)).toMatchObject({ kind: 'null' });
    expect(renderVariable('Bytes', 'AAAA')).toMatchObject({ kind: 'bytes', short: 'Binary value' });
    expect(renderVariable('File', 'x', { filename: 'invoice.pdf' })).toMatchObject({ kind: 'bytes', short: 'File: invoice.pdf' });
  });

  it('every recorded variable renders', () => {
    for (const f of ['finished-instance', 'stuck-instance']) {
      for (const v of fixture<Array<{ type: string; value: unknown; valueInfo: Record<string, unknown> }>>(`history-variable-instance/${f}.json`)) {
        const r = renderVariable(v.type, v.value, v.valueInfo);
        expect(r.short.length).toBeLessThanOrEqual(MAX_INLINE_CHARS);
        expect(r.kind).not.toBe('unknown');
      }
    }
  });
});
