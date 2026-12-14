import { DurationChart } from '@/features/metrics/components/DurationChart';
import { FilterBar } from '@/features/metrics/components/FilterBar';
import { KpiRow } from '@/features/metrics/components/KpiRow';
import { OutcomesChart } from '@/features/metrics/components/OutcomesChart';
import { ProcessComparison } from '@/features/metrics/components/ProcessComparison';
import { rangeLabel } from '@/features/metrics/filters';
import { useProcesses } from '@/features/metrics/hooks';
import { useFilters } from '@/features/metrics/useFilters';
import { usePageTitle } from '@/lib/usePageTitle';

export function OverviewPage() {
  const state = useFilters();
  const processes = useProcesses();
  // The overview always covers every process; picking one in the filter opens its page.
  const query = { ...state.query, processKey: undefined, version: undefined };
  const overviewState = { ...state, query, filters: { ...state.filters, process: 'all' } };
  usePageTitle('Overview');

  return (
    <>
      <header className="page__header">
        <h1 className="page__title">All processes</h1>
        <p className="page__subtitle">{rangeLabel(state.filters.range)}</p>
      </header>
      <FilterBar state={overviewState} />
      <KpiRow query={query} filters={overviewState.filters} />
      <div className="grid">
        <OutcomesChart query={query} filters={overviewState.filters} />
        <DurationChart query={query} />
        <div className="span-2">
          <ProcessComparison
            query={query}
            processes={processes.data ?? []}
            processesError={processes.error}
            onRetryProcesses={() => void processes.refetch()}
          />
        </div>
      </div>
    </>
  );
}
