import { BASE_URL } from '@/app/config';
import { NILEFRAME_DASHBOARD_ORIGIN } from './dashboard-config';

const origin = (value: string | undefined) => {
  if (!value) return null;
  try {
    const url = new URL(value);
    const development = process.env.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(development && url.protocol === 'http:')) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
};

export const getPanelOrigin = () => origin(process.env.AUTH_URL?.trim() || BASE_URL);

export const getAccessBootstrapConfig = () => {
  const dashboard = origin(
    process.env.NILEFRAME_DASHBOARD_URL?.trim() || process.env.NILEFRAME_ACCESS_ORIGIN?.trim() || NILEFRAME_DASHBOARD_ORIGIN,
  );
  const panel = getPanelOrigin();
  return dashboard && panel ? { dashboard, panel } : null;
};

export const getEnvironmentAccessConfig = () => {
  const config = getAccessBootstrapConfig();
  const installationId = process.env.NILEFRAME_ACCESS_INSTALLATION_ID;
  const credential = process.env.NILEFRAME_ACCESS_CONNECTOR_KEY;
  if (!config || !installationId || !credential ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(installationId) ||
      !/^[a-zA-Z0-9_-]{43}$/.test(credential)) return null;
  return { ...config, installationId, credential };
};

export type AccessConfig = NonNullable<ReturnType<typeof getEnvironmentAccessConfig>>;

export const accessStateCookie = (panel: string) =>
  panel.startsWith('https:') ? '__Host-nileframe-access-state' : 'nileframe-access-state';
export const ACCESS_STATE_PATTERN = /^[a-zA-Z0-9_-]{43}$/;
export const ACCESS_LINK_PATH = '/api/v1/web/start?action=link';
export const ACCESS_DIRECTORY_PATH = '/?view=panels';
export const PANEL_HANDOFF_DESTINATIONS = {
  users: '/admin/users',
  integrations: '/admin/settings/access',
} as const;

export function getPanelHandoffDestination(section: unknown) {
  if (section === 'users' || section === 'integrations') return PANEL_HANDOFF_DESTINATIONS[section];
  return '/';
}
