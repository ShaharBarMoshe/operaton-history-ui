import type { ReactNode } from 'react';

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  /** Swatch mirrors the mark: rect for bars/areas, line for lines, band for ranges. */
  shape: 'rect' | 'line' | 'band';
  icon?: ReactNode;
}

export function Legend({ items, label }: { items: LegendItem[]; label: string }) {
  return (
    <ul className="legend" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className="legend__item">
          <span
            className={`legend__swatch legend__swatch--${item.shape}`}
            style={{ background: item.color }}
            aria-hidden="true"
          />
          {item.icon}
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
