import type { JSX, SVGProps } from 'react';
import type { StatusRole } from '@/config/outcomes';
import { CheckIcon, FailureIcon, RunningIcon, StuckIcon, WarningIcon } from './icons';

type IconComponent = (p: SVGProps<SVGSVGElement> & { size?: number }) => JSX.Element;

/** Icon per status role; paired with a text label wherever it appears. */
export const ROLE_ICON: Readonly<Record<StatusRole, IconComponent>> = {
  good: CheckIcon,
  warning: WarningIcon,
  critical: FailureIcon,
  neutral: RunningIcon,
  serious: StuckIcon,
};
