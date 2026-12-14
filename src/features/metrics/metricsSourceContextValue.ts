import { createContext } from 'react';
import type { MetricsSource } from './MetricsSource';

export const MetricsSourceContext = createContext<MetricsSource | null>(null);
