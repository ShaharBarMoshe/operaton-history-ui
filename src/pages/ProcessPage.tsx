import { useId, type CSSProperties } from 'react';
import { useParams } from 'react-router';
import { processColor, processLabel } from '@/config/processes';
import { InstanceTable } from '@/features/instances/InstanceTable';
import { DurationChart } from '@/features/metrics/components/DurationChart';
import { FilterBar } from '@/features/metrics/components/FilterBar';
import { KpiRow } from '@/features/metrics/components/KpiRow';
import { OutcomesChart } from '@/features/metrics/components/OutcomesChart';
import { rangeLabel } from '@/features/metrics/filters';
import { useProcesses } from '@/features/metrics/hooks';
import { useFilters } from '@/features/metrics/useFilters';
import { ActivityPanels } from '@/features/processes/ActivityPanels';
import { useColorScheme } from '@/lib/colorScheme';
import { usePageTitle } from '@/lib/usePageTitle';
import { NotFoundPage } from './NotFoundPage';

export function ProcessPage() {
  const { key = '' } = useParams();
  const state = useFilters(key);
  const processes = useProcesses();
  const scheme = useColorScheme();
  const versionId = useId();
  const process = processes.data?.find((p) => p.key === key);
  const name = processLabel(key, process?.name);
  usePageTitle(name);

  if (processes.isSuccess && !process) {
    return <NotFoundPage message={`No process with key "${key}" is deployed on the engine.`} />;
  }

  const selectedVersion =
    state.filters.version === 'all'
      ? undefined
      : process?.versions.find((v) => v.version === state.filters.version);
  const definition = selectedVersion ?? process?.latest;

  return (
    <>
      <header
        className="page__header page__header--lane"
        style={{ '--lane': processColor(key, scheme) } as CSSProperties}
      >
        <div>
          <h1 className="page__title">{name}</h1>
          <p className="page__subtitle">
            Key {key}
            {process && `, latest version ${process.latest.version}`}. {rangeLabel(state.filters.range)}
          </p>
        </div>
        {process && process.versions.length > 0 && (
          <div className="filter-bar__field">
            <label htmlFor={versionId}>Version</label>
            <select
              id={versionId}
              value={String(state.filters.version)}
              onChange={(e) =>
                state.setFilters({ version: e.target.value === 'all' ? 'all' : Number(e.target.value) })
              }
              data-testid="version-select"
            >
              <option value="all">All versions</option>
              {process.versions.map((v) => (
                <option key={v.id} value={v.version}>
                  Version {v.version}
                  {v.version === process.latest.version ? ' (latest)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </header>
      <FilterBar state={state} showOutcome />
      <KpiRow query={state.query} filters={state.filters} />
      <div className="grid">
        <OutcomesChart query={state.query} filters={state.filters} />
        <DurationChart query={state.query} />
        <ActivityPanels query={state.query} definition={definition} processName={name} />
        <InstanceTable state={state} />
      </div>
    </>
  );
}
