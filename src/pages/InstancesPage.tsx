import { OUTCOME_META } from '@/config/outcomes';
import { processLabel } from '@/config/processes';
import { InstanceTable } from '@/features/instances/InstanceTable';
import { FilterBar } from '@/features/metrics/components/FilterBar';
import { rangeLabel } from '@/features/metrics/filters';
import { useProcesses } from '@/features/metrics/hooks';
import { useFilters } from '@/features/metrics/useFilters';
import { usePageTitle } from '@/lib/usePageTitle';

/** Instance list across processes; the target of KPI tiles and chart segments (P7.8). */
export function InstancesPage() {
  const state = useFilters();
  const processes = useProcesses();
  const { filters } = state;
  const processName =
    filters.process === 'all'
      ? 'All processes'
      : processLabel(filters.process, processes.data?.find((p) => p.key === filters.process)?.name);
  usePageTitle('Instances');

  return (
    <>
      <header className="page__header">
        <h1 className="page__title">
          {filters.outcome === 'all' ? 'Instances' : OUTCOME_META[filters.outcome].plural}
        </h1>
        <p className="page__subtitle">
          {processName}. {rangeLabel(filters.range)}
        </p>
      </header>
      <FilterBar state={state} showOutcome showGranularity={false} processMode="filter" />
      <div className="grid">
        <InstanceTable state={state} showProcess={filters.process === 'all'} />
      </div>
    </>
  );
}
