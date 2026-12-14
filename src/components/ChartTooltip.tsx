import type { ReactNode } from 'react';

export interface TooltipRow {
  key: string;
  label: string;
  value: string;
  /** Series color for the line key. */
  color?: string;
  icon?: ReactNode;
}

/** Tooltip body: values lead, labels follow; series keyed by a short line, not a box (dataviz). */
export function ChartTooltip({
  title,
  rows,
  footer,
}: {
  title: string;
  rows: TooltipRow[];
  footer?: string;
}) {
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip__title">{title}</p>
      <dl className="chart-tooltip__rows">
        {rows.map((r) => (
          <div key={r.key} className="chart-tooltip__row">
            <dt>
              {r.color && <span className="line-key" style={{ background: r.color }} aria-hidden="true" />}
              {r.icon}
              {r.label}
            </dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {footer && <p className="chart-tooltip__footer">{footer}</p>}
    </div>
  );
}
