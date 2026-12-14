import { OUTCOME_META, type Outcome } from '@/config/outcomes';
import { ROLE_ICON } from './roleIcons';

/** Outcome as icon + label (color is never the only signal). */
export function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const meta = OUTCOME_META[outcome];
  const Icon = ROLE_ICON[meta.role];
  return (
    <span className="outcome-badge" data-role={meta.role} data-outcome={outcome} title={meta.description}>
      <Icon className="outcome-badge__icon" />
      <span>{meta.label}</span>
    </span>
  );
}
