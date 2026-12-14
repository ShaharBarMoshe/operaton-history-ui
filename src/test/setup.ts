/**
 * Unit-test setup (jsdom): DOM matchers, axe matcher, MSW serving the recorded engine fixtures, a fixed
 * clock (the day the fixtures were recorded) and the browser APIs jsdom lacks (ResizeObserver,
 * matchMedia) that Recharts and the color-scheme store use.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import type { AxeResults } from 'axe-core';
import { FIXTURE_NOW } from './fixtures';
import { server } from './msw/server';

// vitest-axe's own matcher predates Vitest 5's expect internals; this is the same check.
expect.extend({
  toHaveNoViolations(results: AxeResults) {
    const violations = results.violations ?? [];
    return {
      pass: violations.length === 0,
      message: () =>
        violations
          .map(
            (v) =>
              `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}\n    ${n.failureSummary ?? ''}`).join('\n')}`,
          )
          .join('\n\n') || 'expected axe violations',
    };
  },
});

class ResizeObserverStub {
  private readonly cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(target: Element) {
    // Give Recharts' ResponsiveContainer a real size so charts render their marks.
    this.cb(
      [{ target, contentRect: { width: 800, height: 300 } as DOMRectReadOnly } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// Recharts measures with getBoundingClientRect; jsdom returns zeros.
const rectStub = { x: 0, y: 0, top: 0, left: 0, bottom: 300, right: 800, width: 800, height: 300 };
HTMLElement.prototype.getBoundingClientRect = function () {
  return { ...rectStub, toJSON: () => rectStub } as DOMRect;
};
Object.defineProperties(HTMLElement.prototype, {
  clientWidth: { configurable: true, get: () => 800 },
  clientHeight: { configurable: true, get: () => 300 },
  offsetWidth: { configurable: true, get: () => 800 },
  offsetHeight: { configurable: true, get: () => 300 },
});

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => {
  // Freeze Date only (not timers): presets resolve to the recorded 30-day window.
  vi.setSystemTime(FIXTURE_NOW);
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.useRealTimers();
  localStorage.clear();
});
afterAll(() => server.close());
