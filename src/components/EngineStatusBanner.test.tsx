/** P10.U1: engine status banner for network error, 401 and 5xx; Retry recovers. */
import { screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { describeError, EngineApiError } from '@/api/errors';
import { TEST_ENGINE } from '@/test/fixtures';
import { fixtureResponse } from '@/test/msw/engine';
import { server } from '@/test/msw/server';
import { renderApp, renderWithProviders } from '@/test/render';
import { engineKeys } from '@/features/metrics/queryKeys';
import { EngineStatusBanner } from './EngineStatusBanner';

type Mode = 'ok' | 'network' | '401' | '502' | '503' | '500-engine';

/** Switchable engine: every request fails the same way until the mode is 'ok'. */
function engineMode(initial: Mode) {
  const state = { mode: initial };
  const respond = ({ request }: { request: Request }) => {
    switch (state.mode) {
      case 'network':
        return HttpResponse.error();
      case '401':
        return new HttpResponse(null, { status: 401, statusText: 'Unauthorized' });
      case '502':
        return new HttpResponse('', { status: 502, statusText: 'Bad Gateway' });
      case '503':
        return new HttpResponse('Service Unavailable', { status: 503 });
      case '500-engine':
        return HttpResponse.json({ type: 'ProcessEngineException', message: 'boom' }, { status: 500 });
      default:
        return fixtureResponse(request);
    }
  };
  server.use(http.get(`${TEST_ENGINE}/*`, respond), http.post(`${TEST_ENGINE}/*`, respond));
  return state;
}

describe('EngineStatusBanner', () => {
  it.each([
    ['network error', 'network', 'unreachable', 'The process engine is not reachable', /make engine/],
    ['proxy 502 (engine down behind the dev proxy)', '502', 'unreachable', 'The process engine is not reachable', /make engine/],
    ['proxy 503', '503', 'unreachable', 'The process engine is not reachable', /make engine/],
    ['401', '401', 'auth', 'The engine rejected the dashboard credentials', /ENGINE_USER and ENGINE_PASSWORD/],
  ] as const)('%s -> %s banner', async (_, mode, kind, title, hint) => {
    engineMode(mode);
    renderWithProviders(<EngineStatusBanner />);
    const banner = await screen.findByTestId('engine-banner');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveAttribute('data-kind', kind);
    expect(banner).toHaveTextContent(title);
    expect(banner).toHaveTextContent(hint);
    expect(within(banner).getByRole('button', { name: /retry/i })).toBeEnabled();
  });

  it('an engine 500 with an engine error body is not an outage: no banner', async () => {
    engineMode('500-engine');
    renderWithProviders(
      <>
        <EngineStatusBanner />
        <p>rendered</p>
      </>,
    );
    await screen.findByText('rendered');
    // let the probe settle
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('engine-banner')).toBeNull();
  });

  it('no banner while the engine answers', async () => {
    engineMode('ok');
    renderWithProviders(<EngineStatusBanner />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('engine-banner')).toBeNull();
  });

  it('Retry hides the banner and reloads failed widgets once the engine is back', async () => {
    const engine = engineMode('network');
    const { user, queryClient } = renderApp('/');
    const banner = await screen.findByTestId('engine-banner');
    // widgets show their own inline error too
    expect(await screen.findByRole('alert', { name: 'Key figures' })).toHaveTextContent('Retry');

    // let every failing widget settle (each failure re-probes the engine)
    await waitFor(() => expect(queryClient.isFetching()).toBe(0), { timeout: 5000 });
    engine.mode = 'ok';
    const retry = within(banner).getByRole('button', { name: /retry/i });
    expect(retry).toBeEnabled();
    await user.click(retry);

    await waitFor(() => expect(screen.queryByTestId('engine-banner')).toBeNull(), { timeout: 3000 });
    await waitFor(() => expect(screen.getByTestId('kpi-started-value')).toHaveTextContent('2,212'));
  });
});

describe('EngineStatusBanner while the engine stays down / comes back', () => {
  it('stays mounted across re-probes (no flicker, no repeated alert announcement)', async () => {
    engineMode('network');
    const { queryClient } = renderWithProviders(<EngineStatusBanner />);
    const banner = await screen.findByTestId('engine-banner');
    for (let i = 0; i < 3; i += 1) {
      await queryClient.invalidateQueries({ queryKey: engineKeys.health });
      expect(screen.getByTestId('engine-banner')).toBe(banner);
    }
    expect(banner.isConnected).toBe(true);
  });

  it('recovers by itself on the next probe and reloads the widgets that failed', async () => {
    const engine = engineMode('network');
    const { queryClient } = renderApp('/');
    await screen.findByTestId('engine-banner');
    expect(await screen.findByRole('alert', { name: 'Key figures' })).toBeInTheDocument();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0), { timeout: 5000 });

    engine.mode = 'ok';
    // real probes take time, so the re-probe renders its in-flight state before succeeding
    server.use(
      http.get(`${TEST_ENGINE}/version`, async ({ request }) => {
        await delay(50);
        return fixtureResponse(request);
      }),
    );
    // what the 5 s re-check does, without waiting 5 s
    await queryClient.invalidateQueries({ queryKey: engineKeys.health });
    await waitFor(() => expect(screen.queryByTestId('engine-banner')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('kpi-started-value')).toHaveTextContent('2,212'));
  });
});

describe('describeError', () => {
  const err = (kind: EngineApiError['kind'], status = 0) =>
    new EngineApiError({ status, type: 'T', message: 'msg', kind, path: '/x' });

  it('gives a title and hint per error kind', () => {
    expect(describeError(err('unreachable'))).toMatchObject({ kind: 'unreachable', title: 'The process engine is not reachable' });
    expect(describeError(err('auth', 401))).toMatchObject({ kind: 'auth' });
    expect(describeError(err('parse'))).toMatchObject({ kind: 'parse', hint: expect.stringContaining('/x') });
    expect(describeError(err('aborted'))).toMatchObject({ title: 'Request cancelled' });
    expect(describeError(err('http', 500))).toMatchObject({ title: 'The engine returned an error (500)', hint: 'msg' });
    expect(describeError(new Error('plain'))).toEqual({ kind: 'unknown', title: 'Something went wrong', hint: 'plain' });
    expect(describeError('text')).toMatchObject({ hint: 'text' });
  });
});
