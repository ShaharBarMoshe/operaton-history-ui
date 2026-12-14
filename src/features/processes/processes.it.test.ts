/**
 * P8.I1: activity statistics for loan-approval against the seeded engine. Manual review is the slowest
 * activity, worst in the seeded "bad week" (ISO week 46, days 35-29 before the seed day).
 */
import { addDays, setISOWeek, startOfISOWeek } from 'date-fns';
import { describe, expect, it } from 'vitest';
import { count, engineSource, rest, settled } from '@/test/it/engine';
import { isWorkActivity } from '../metrics/aggregate';
import { finishedWindow } from '../metrics/engineQueries';
import { resolveRange } from '../metrics/filters';

const range90 = () => resolveRange({ kind: 'preset', preset: '90d' }, new Date());

function isoWeek(week: number, year = 2026) {
  const start = startOfISOWeek(setISOWeek(new Date(year, 5, 1), week));
  return { start, end: addDays(start, 7) };
}

describe('P8.I1 activity stats for loan-approval', () => {
  it('Manual review is the slowest activity over the seeded 90 days', async () => {
    const stats = await engineSource().getActivityStats({ ...range90(), granularity: 'week', processKey: 'loan-approval' });
    const work = stats.filter((s) => isWorkActivity(s.activityType) && s.count > 0);
    expect(work[0]).toMatchObject({ activityId: 'Task_ManualReview', activityName: 'Manual review', activityType: 'userTask' });
    expect(work[0]!.avgMs!).toBeGreaterThan(work[1]!.avgMs! * 10);
    // the list is sorted slowest first overall, too
    expect(stats[0]!.activityId).toBe('Task_ManualReview');
  });

  it('counts and averages equal direct activity-instance queries for the same window', async () => {
    const q = { ...range90(), granularity: 'week' as const, processKey: 'loan-approval' };
    await settled(
      async () => {
        const [stats, n, longest] = await Promise.all([
          engineSource().getActivityStats(q),
          count('/history/activity-instance/count', { activityId: 'Task_ManualReview', finished: true, ...finishedWindow(q) }),
          rest<Array<{ durationInMillis: number }>>('/history/activity-instance', {
            activityId: 'Task_ManualReview',
            finished: true,
            ...finishedWindow(q),
            sortBy: 'duration',
            sortOrder: 'desc',
            maxResults: 1,
          }),
        ]);
        return { review: stats.find((s) => s.activityId === 'Task_ManualReview')!, n, longest: longest[0]!.durationInMillis };
      },
      ({ review, n, longest }) => {
        expect(review.count).toBe(n);
        expect(review.maxMs).toBe(longest);
        expect(review.p95Ms!).toBeLessThanOrEqual(longest);
        expect(review.p95Ms!).toBeGreaterThanOrEqual(review.avgMs! * 0.5);
      },
    );
  });

  it('the bad week (ISO week 46) has a much slower Manual review than the weeks around it', async () => {
    const source = engineSource();
    const avg = async (week: number) => {
      const stats = await source.getActivityStats({ ...isoWeek(week), granularity: 'day', processKey: 'loan-approval' });
      return stats.find((s) => s.activityId === 'Task_ManualReview')?.avgMs ?? 0;
    };
    const [before, bad, after] = await Promise.all([avg(44), avg(46), avg(48)]);
    expect(bad).toBeGreaterThan(2 * before);
    expect(bad).toBeGreaterThan(2 * after);
  });
});
