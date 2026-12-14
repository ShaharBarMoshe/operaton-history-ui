/** Client-visible settings. Credentials are never read here: the dev proxy adds them. */
export const ENGINE_REST_BASE = '/engine-rest';

// import.meta.env is undefined outside Vite (Node scripts), hence the optional chain.
const cockpitBase = (import.meta.env?.VITE_COCKPIT_URL as string | undefined)?.replace(/\/$/, '');

export const COCKPIT_BASE_URL = cockpitBase || 'http://localhost:8080/operaton/app/cockpit/default';

export function cockpitInstanceUrl(processInstanceId: string): string {
  return `${COCKPIT_BASE_URL}/#/process-instance/${encodeURIComponent(processInstanceId)}`;
}
