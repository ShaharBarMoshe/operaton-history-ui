/**
 * Chart color roles (dataviz skill). Values come from the skill's documented reference palette and were
 * validated with validate_palette.js against this app's chart surfaces; results in docs/design/palette.md.
 *
 * Charts receive hex values (SVG presentation attributes cannot resolve CSS custom properties), so this
 * module is the JS twin of the --viz-* tokens in styles/tokens.css. Keep both in sync.
 */
import type { StatusRole } from './outcomes';

export type ColorScheme = 'light' | 'dark';

/** Categorical slots in fixed order. Never cycled: a 9th entity folds into "Other". */
export const CATEGORICAL: Readonly<Record<ColorScheme, readonly string[]>> = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};

export const OTHER_COLOR: Readonly<Record<ColorScheme, string>> = { light: '#9aa5b1', dark: '#5b6672' };

/** Fixed status scale, identical in both schemes. Always shipped with an icon and a label. */
export const STATUS: Readonly<Record<StatusRole, string>> = {
  good: '#0aac23',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
  neutral: '#8a96a3',
};

/** Ink for a label set inside a status fill (white, except near-black on warning). */
export const STATUS_INK: Readonly<Record<StatusRole, string>> = {
  good: '#ffffff',
  warning: '#0b0b0b',
  serious: '#0b0b0b',
  critical: '#ffffff',
  neutral: '#0b0b0b',
};

/**
 * Five-step sequential blue for magnitude (BPMN duration heat). Index 0 = least, 4 = most.
 * Light runs light->dark; dark mode flips the anchor so "more" is brighter against the dark surface.
 */
export const SEQUENTIAL: Readonly<Record<ColorScheme, readonly string[]>> = {
  light: ['#84b9f3', '#519ced', '#2370cd', '#1757ac', '#0e3d7e'],
  dark: ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8'],
};

/** Label ink inside each sequential step (checked with apca/contrast, see docs/design/palette.md). */
export const SEQUENTIAL_INK: Readonly<Record<ColorScheme, readonly string[]>> = {
  light: ['#17202a', '#17202a', '#ffffff', '#ffffff', '#ffffff'],
  dark: ['#ffffff', '#ffffff', '#17202a', '#17202a', '#17202a'],
};

export interface ChartChrome {
  surface: string;
  textPrimary: string;
  textSecondary: string;
  grid: string;
  axis: string;
  /** Neutral ink for de-emphasised single-series marks. */
  muted: string;
  /** Diagram stroke and label colors for bpmn-js. */
  diagramStroke: string;
  diagramFill: string;
  /** Accent for "selected" and path highlights (not a status color). */
  accent: string;
}

export const CHROME: Readonly<Record<ColorScheme, ChartChrome>> = {
  light: {
    surface: '#ffffff',
    textPrimary: '#17202a',
    textSecondary: '#5b6672',
    grid: '#e7eaee',
    axis: '#c2c9d1',
    muted: '#9aa5b1',
    diagramStroke: '#3a4551',
    diagramFill: '#ffffff',
    accent: '#1f5fbf',
  },
  dark: {
    surface: '#161c23',
    textPrimary: '#e8ecf0',
    textSecondary: '#9aa5b1',
    grid: '#262e37',
    axis: '#46505b',
    muted: '#5b6672',
    diagramStroke: '#c5ced8',
    diagramFill: '#161c23',
    accent: '#7fb2ff',
  },
};

export function sequentialStep(value: number, max: number, steps = 5): number {
  if (!(max > 0) || !(value > 0)) return 0;
  const ratio = Math.min(1, value / max);
  return Math.min(steps - 1, Math.floor(ratio * steps));
}
