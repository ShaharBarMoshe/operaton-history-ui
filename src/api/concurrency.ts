/**
 * Minimal promise limiter: at most `max` tasks run at once, the rest wait in FIFO order.
 * One limiter is shared by every request an EngineRestMetricsSource makes (ADR 0001: <= 6 in flight).
 */
export interface Limiter {
  <T>(task: () => Promise<T>): Promise<T>;
  readonly active: number;
  readonly pending: number;
  /** Highest number of tasks that ran at the same time; useful for tests. */
  readonly peak: number;
}

export function createLimiter(max: number): Limiter {
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be a positive integer');
  let active = 0;
  let peak = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    if (active >= max) return;
    const start = queue.shift();
    if (start) start();
  };

  const run = <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active += 1;
        peak = Math.max(peak, active);
        let p: Promise<T>;
        try {
          p = task();
        } catch (e) {
          p = Promise.reject(e);
        }
        p.then(resolve, reject).finally(() => {
          active -= 1;
          next();
        });
      });
      next();
    });

  Object.defineProperties(run, {
    active: { get: () => active },
    pending: { get: () => queue.length },
    peak: { get: () => peak },
  });
  return run as Limiter;
}
