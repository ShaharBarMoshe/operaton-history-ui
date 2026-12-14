import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { EngineStatusBanner } from '@/components/EngineStatusBanner';
import { MoonIcon, SunIcon } from '@/components/icons';
import { processColor, processLabel } from '@/config/processes';
import { useProcesses } from '@/features/metrics/hooks';
import { toggleColorScheme, useColorScheme } from '@/lib/colorScheme';
import { processHref } from '@/lib/links';

/** Keep the date range and granularity when moving between pages. */
function carriedSearch(params: URLSearchParams): string {
  const keep = new URLSearchParams();
  for (const key of ['range', 'from', 'to', 'granularity']) {
    const v = params.get(key);
    if (v) keep.set(key, v);
  }
  const qs = keep.toString();
  return qs ? `?${qs}` : '';
}

function ProcessRail() {
  const processes = useProcesses();
  const scheme = useColorScheme();
  const [params] = useSearchParams();
  const keys = (processes.data ?? []).map((p) => p.key);
  return (
    <nav className="rail" aria-label="Processes">
      <p className="rail__heading" id="rail-heading">
        Processes
      </p>
      <ul className="rail__list" aria-labelledby="rail-heading">
        <li>
          <NavLink to={`/${carriedSearch(params)}`} end className="rail__link">
            <span className="rail__lane rail__lane--all" aria-hidden="true" />
            All processes
          </NavLink>
        </li>
        {(processes.data ?? []).map((p) => (
          <li key={p.key}>
            <NavLink to={processHref(p.key, carriedSearch(params))} className="rail__link">
              <span
                className="rail__lane"
                style={{ background: processColor(p.key, scheme, keys) }}
                aria-hidden="true"
              />
              <span className="rail__name">{processLabel(p.key, p.name)}</span>
              <span className="rail__meta">v{p.latest.version}</span>
            </NavLink>
          </li>
        ))}
        {processes.isPending && <li className="rail__meta rail__pending">Loading processes…</li>}
      </ul>
    </nav>
  );
}

function ThemeToggle() {
  const scheme = useColorScheme();
  const next = scheme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="button button--ghost theme-toggle"
      onClick={toggleColorScheme}
      data-testid="theme-toggle"
    >
      {scheme === 'dark' ? <SunIcon /> : <MoonIcon />}
      <span className="visually-hidden">Switch to {next} theme</span>
    </button>
  );
}

export function AppShell() {
  const location = useLocation();
  const [params] = useSearchParams();
  return (
    <div className="shell">
      <a href="#content" className="skip-link">
        Skip to content
      </a>
      <header className="topbar">
        <NavLink to={`/${carriedSearch(params)}`} className="brand">
          <svg className="brand__mark" viewBox="0 0 20 20" aria-hidden="true">
            <rect x="1" y="3" width="18" height="4" rx="1" fill="var(--lane-1)" />
            <rect x="1" y="8" width="12" height="4" rx="1" fill="var(--lane-2)" />
            <rect x="1" y="13" width="15" height="4" rx="1" fill="var(--lane-3)" />
          </svg>
          Process Insights
        </NavLink>
        <nav aria-label="Primary" className="topbar__nav">
          <NavLink to={`/${carriedSearch(params)}`} end className="topbar__link">
            Overview
          </NavLink>
          <NavLink
            to={`/instances${carriedSearch(params)}`}
            className={({ isActive }) =>
              `topbar__link${isActive && location.pathname === '/instances' ? ' active' : ''}`
            }
            end
          >
            Instances
          </NavLink>
        </nav>
        <ThemeToggle />
      </header>
      <EngineStatusBanner />
      <div className="shell__body">
        <ProcessRail />
        <main className="page" id="content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
