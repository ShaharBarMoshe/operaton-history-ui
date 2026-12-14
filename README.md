# Operaton History UI

A React dashboard for the **history and metrics of Camunda 7 / Operaton process instances**. It talks only to the standard engine REST API (`/engine-rest`), so it works against any Camunda 7–compatible engine. It was built and tested against Operaton 2.2.2.

It answers questions like:

- How many instances **started**, **succeeded**, **ended with a business error**, or **failed technically** in a period?
- How long does a process take on average, and what is the 95th percentile?
- Which activity is the **bottleneck**, and where are the **open incidents**?
- What exactly happened in **one instance**?

![Overview, light mode](docs/screenshots/overview-light.png)

## Features

- **Overview:** KPI tiles with a comparison to the previous period, outcomes over time, duration over time, and a comparison across processes.
- **Process drill-down:** BPMN diagram with a per-activity duration heatmap, ranked bottlenecks, and a server-paged instance table.
- **Instance page:** summary, activity timeline, executed path on the diagram, incidents, variables, and a link to Cockpit.
- **Filters in the URL:** date range (7 / 30 / 90 days or custom), process, and grouping. Any view can be shared as a link.
- **Accessible:** every chart has a "View as table" toggle. Outcomes use an icon and a label, never colour alone. Keyboard navigable, light and dark themes, axe-clean.
- **Resilient:** a clear banner when the engine is down or the credentials are wrong, with automatic recovery.

## Screenshots

|                    | Light                                    | Dark                                    |
| ------------------ | ---------------------------------------- | --------------------------------------- |
| Overview           | ![](docs/screenshots/overview-light.png) | ![](docs/screenshots/overview-dark.png) |
| Process drill-down | ![](docs/screenshots/process-light.png)  | ![](docs/screenshots/process-dark.png)  |
| Instance history   | ![](docs/screenshots/instance-light.png) | ![](docs/screenshots/instance-dark.png) |

| Technical failures list                | Mobile                                   | Engine down                        | Wrong credentials                 |
| -------------------------------------- | ---------------------------------------- | ---------------------------------- | --------------------------------- |
| ![](docs/screenshots/instances-tf.png) | ![](docs/screenshots/process-mobile.png) | ![](docs/screenshots/err-down.png) | ![](docs/screenshots/err-401.png) |

## Requirements

- Node.js 20.19+ or 22.12+ (required by Vite 8; developed on Node 24)
- A running Camunda 7 or Operaton engine with:
  - the REST API at `/engine-rest`
  - **history level `full`** (activity and variable history are needed)
  - Basic authentication enabled, or no authentication

## Quick start

```bash
npm install
cp .env.example .env.local   # then edit the engine URL and credentials
npm run dev                  # http://localhost:5173
```

The Vite dev server proxies `/engine-rest` to `ENGINE_URL` and adds the Basic auth header itself. Credentials stay on the server side and never reach the browser bundle, and no CORS setup is needed.

| Variable                          | Default                                              | Purpose                              |
| --------------------------------- | ---------------------------------------------------- | ------------------------------------ |
| `ENGINE_URL`                      | `http://localhost:8080`                              | Engine base URL (the proxy target)   |
| `ENGINE_USER` / `ENGINE_PASSWORD` | `demo` / `demo`                                      | REST Basic auth                      |
| `VITE_COCKPIT_URL`                | `http://localhost:8080/operaton/app/cockpit/default` | Target of the "Open in Cockpit" link |

> Operaton throttles logins after a failed attempt. If you mistype the password, even the correct one is rejected for a few seconds.

## Adapting it to your processes

The outcome classes are defined in `src/config/outcomes.ts`:

| Outcome             | Rule                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `SUCCESS`           | Completed at one of the process's success end events             |
| `BUSINESS_ERROR`    | Completed at one of its error end events (e.g. _Loan rejected_)  |
| `TECHNICAL_FAILURE` | Internally or externally terminated, or completed with incidents |
| `RUNNING` / `STUCK` | Not finished. `STUCK` means it has an open incident.             |

List your process keys and their end event ids there, and give each process a colour in `src/config/processes.ts`. The REST history does not return the end event of an instance, so the app finds it with `executedActivityIdIn` queries. Without this configuration, every completed instance counts as a success.

## Architecture

- **Stack:** React 19, TypeScript (strict), Vite, React Router 7, TanStack Query 5, zod, Recharts, bpmn-js.
- **State:** TanStack Query holds all server data and URL search params hold the filters. There is no Redux.
- **Data layer:** the UI depends only on the `MetricsSource` interface (`src/features/metrics/MetricsSource.ts`). `EngineRestMetricsSource` implements it on top of 11 engine REST endpoints, with at most 6 requests in flight. A backend-for-frontend could replace it without touching the UI.
- **Validation:** every engine response is parsed with zod at the boundary (`src/api/schemas.ts`).
- **Durations:** computed from finished instances, so day and week buckets and the p95 work. The engine's own duration report only supports month and quarter, and it groups by start month.

```
src/
  api/          typed REST client, zod schemas, engine date format, concurrency limiter
  app/          providers, router
  config/       outcome classification, process colours
  features/     metrics (MetricsSource, hooks, aggregation), processes, instances
  pages/        overview, process, instance list, instance
  components/   shared UI (KPI tiles, charts, banner, ...)
  test/         fixtures recorded from a real engine, MSW handlers, test helpers
e2e/            Playwright specs
```

## Scripts and tests

| Command                                | What it does                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                          | Dev server with the engine proxy                                                                                               |
| `npm run build` / `npm run preview`    | Production build and local preview                                                                                             |
| `npm run lint`                         | Type check and ESLint                                                                                                          |
| `npm test`                             | **Unit tests** (Vitest + Testing Library + MSW, served from recorded fixtures). No engine needed.                              |
| `npx vitest run --project integration` | **Integration tests**: real HTTP calls to the engine at `ENGINE_URL`, each compared with direct REST queries                   |
| `npm run e2e`                          | **Playwright** end-to-end, accessibility (axe) and performance tests. Starts the dev server itself and needs a running engine. |
| `npm run record-fixtures`              | Re-record the unit-test fixtures from a live engine                                                                            |

The integration and end-to-end suites expect an engine seeded with the three sample processes `order-fulfillment`, `loan-approval` and `invoice-approval`. `npm run test:it` assumes a sibling `../scripts/it-engine-up.sh` from the original project layout. Outside it, use the `npx vitest` command above.

## License

[MIT](LICENSE) © 2026 Shahar Bar-Moshe
