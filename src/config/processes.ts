import { CATEGORICAL, OTHER_COLOR, type ColorScheme } from './palette';

/**
 * Known processes in their fixed color order. Color follows the process key, never its rank or the
 * current filter: order-fulfillment is always slot 1, loan-approval slot 2, invoice-approval slot 3.
 */
export const KNOWN_PROCESS_KEYS = ['order-fulfillment', 'loan-approval', 'invoice-approval'] as const;

export const PROCESS_LABELS: Readonly<Record<string, string>> = {
  'order-fulfillment': 'Order fulfillment',
  'loan-approval': 'Loan approval',
  'invoice-approval': 'Invoice approval',
};

/**
 * Slot index for a process key. Known keys take their fixed slot; other keys follow in alphabetical
 * order so the assignment is stable across pages. Returns -1 past the 8th slot ("Other").
 */
export function processSlot(key: string, allKeys: readonly string[] = []): number {
  const known = (KNOWN_PROCESS_KEYS as readonly string[]).indexOf(key);
  if (known >= 0) return known;
  const extras = [...new Set(allKeys)]
    .filter((k) => !(KNOWN_PROCESS_KEYS as readonly string[]).includes(k))
    .sort();
  if (!extras.includes(key)) extras.push(key);
  const slot = KNOWN_PROCESS_KEYS.length + extras.indexOf(key);
  return slot < CATEGORICAL.light.length ? slot : -1;
}

export function processColor(key: string, scheme: ColorScheme, allKeys: readonly string[] = []): string {
  const slot = processSlot(key, allKeys);
  return slot >= 0 ? (CATEGORICAL[scheme][slot] ?? OTHER_COLOR[scheme]) : OTHER_COLOR[scheme];
}

export function processLabel(key: string, name?: string | null): string {
  return name || PROCESS_LABELS[key] || key;
}

/** Sort keys into their fixed display order. */
export function sortProcessKeys(keys: readonly string[]): string[] {
  return [...keys].sort((a, b) => {
    const sa = processSlot(a, keys);
    const sb = processSlot(b, keys);
    return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb) || a.localeCompare(b);
  });
}
