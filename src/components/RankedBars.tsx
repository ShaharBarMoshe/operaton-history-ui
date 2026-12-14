import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';

export interface RankedBarItem {
  key: string;
  label: ReactNode;
  /** Plain-text name for accessible labels and tooltips. */
  name: string;
  value: number | null;
  /** Formatted value printed at the bar tip. */
  display: string;
  color: string;
  /** Optional secondary marker on the same scale (e.g. p95), drawn as a tick. */
  marker?: { value: number; display: string; label: string } | null;
  /** Extra details for hover/focus. */
  detail?: string;
  href?: string;
}

export interface RankedBarsProps {
  items: RankedBarItem[];
  /** Accessible name of the list. */
  label: string;
  /** Sort largest first (default). Pass false to keep the given order. */
  sort?: boolean;
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  markerColor?: string;
  testId?: string;
}

/**
 * Horizontal bars on one baseline, largest first (dataviz "ranked bars"). Plain HTML so each row is
 * keyboard reachable; the value is printed at the tip, so hover is never the only way to read it.
 */
export function RankedBars({
  items,
  label,
  sort = true,
  selectedKey,
  onSelect,
  markerColor,
  testId,
}: RankedBarsProps) {
  const ordered = sort ? [...items].sort((a, b) => (b.value ?? -1) - (a.value ?? -1)) : items;
  const max = Math.max(0, ...ordered.map((i) => Math.max(i.value ?? 0, i.marker?.value ?? 0)));

  return (
    <ol className="ranked-bars" aria-label={label} data-testid={testId}>
      {ordered.map((item) => {
        const pct = max > 0 && item.value !== null ? (item.value / max) * 100 : 0;
        const markerPct = max > 0 && item.marker ? (item.marker.value / max) * 100 : null;
        const tip = [
          item.name,
          item.display,
          item.marker ? `${item.marker.label} ${item.marker.display}` : null,
          item.detail,
        ]
          .filter(Boolean)
          .join(', ');
        const inner = (
          <>
            <span className="ranked-bars__label">{item.label}</span>
            <span className="ranked-bars__track" aria-hidden="true">
              <span
                className="ranked-bars__bar"
                style={{ '--bar-pct': `${pct}%`, background: item.color } as CSSProperties}
              />
              {markerPct !== null && (
                <span
                  className="ranked-bars__marker"
                  style={{ left: `${markerPct}%`, background: markerColor } as CSSProperties}
                />
              )}
            </span>
            <span className="ranked-bars__value">
              {item.display}
              {item.marker && (
                <span className="ranked-bars__marker-value">{` ${item.marker.label} ${item.marker.display}`}</span>
              )}
            </span>
          </>
        );
        const selected = selectedKey === item.key;
        return (
          <li key={item.key} className="ranked-bars__row" data-selected={selected ? '' : undefined}>
            {onSelect ? (
              <button
                type="button"
                className="ranked-bars__hit"
                aria-pressed={selected}
                title={tip}
                onClick={() => onSelect(item.key)}
              >
                {inner}
              </button>
            ) : item.href ? (
              <Link className="ranked-bars__hit" to={item.href} title={tip}>
                {inner}
              </Link>
            ) : (
              <div className="ranked-bars__hit" title={tip}>
                {inner}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
