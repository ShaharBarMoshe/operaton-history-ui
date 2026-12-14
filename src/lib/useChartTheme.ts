import { useMemo } from 'react';
import {
  CATEGORICAL,
  CHROME,
  SEQUENTIAL,
  SEQUENTIAL_INK,
  STATUS,
  STATUS_INK,
  type ColorScheme,
} from '@/config/palette';
import { useColorScheme } from './colorScheme';

export interface ChartTheme {
  scheme: ColorScheme;
  chrome: (typeof CHROME)[ColorScheme];
  categorical: readonly string[];
  sequential: readonly string[];
  sequentialInk: readonly string[];
  status: typeof STATUS;
  statusInk: typeof STATUS_INK;
}

/** Resolved hex colors for the scheme on screen (Recharts and bpmn-js need concrete values). */
export function useChartTheme(): ChartTheme {
  const scheme = useColorScheme();
  return useMemo(
    () => ({
      scheme,
      chrome: CHROME[scheme],
      categorical: CATEGORICAL[scheme],
      sequential: SEQUENTIAL[scheme],
      sequentialInk: SEQUENTIAL_INK[scheme],
      status: STATUS,
      statusInk: STATUS_INK,
    }),
    [scheme],
  );
}
