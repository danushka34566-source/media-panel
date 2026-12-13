import { accessiblePanels } from '@/access/panels';
import { accessRequest } from '@/access/request';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
jest.mock('server-only', () => ({}));
jest.mock('../src/access/enrollment', () => ({ getAccessConfig: jest.fn() }));
jest.mock('../src/access/request', () => ({ accessRequest: jest.fn() }));
jest.mock('../src/access/settings', () => ({ getConnectorSettings: jest.fn() }));
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getAccessConfig).mockResolvedValue({ dashboard: 'https://directory.test', panel: 'https://panel.test', installationId: 'fixture', credential: 'secret' });
  jest.mocked(getConnectorSettings).mockResolvedValue({ syncEnabled: true } as Awaited<ReturnType<typeof getConnectorSettings>>);
});
it('uses only the authenticated local account ID and strips internal directory fields', async () => {
  const panel = { id: 'c43773d8-5236-47e5-970b-af0ae018ad5e', name: 'Studio', origin: 'https://studio.test', role: 'user', current: false };
  jest.mocked(accessRequest).mockResolvedValue(json({ panels: [{ ...panel, credential: 'must not reach browser' }] }));
  expect(await accessiblePanels('signed-in-local-id')).toEqual({ status: 'ready', panels: [panel] });
  expect(accessRequest).toHaveBeenCalledWith(expect.anything(), 'panels', { localId: 'signed-in-local-id', includePanels: true }, 5000);
});
it.each(['javascript:alert(1)', 'https://user:pass@panel.test', 'https://panel.test/wrong/path', 'http://panel.test'])(
  'rejects an invalid panel destination %s', async origin => {
    jest.mocked(accessRequest).mockResolvedValue(json({ panels: [{ id: 'c43773d8-5236-47e5-970b-af0ae018ad5e', name: 'Panel', role: 'admin', current: false, origin }] }));
    expect(await accessiblePanels('id')).toEqual({ status: 'unavailable', panels: [] });
  },
);
it('does not contact a disabled connector and distinguishes an unavailable directory from no memberships', async () => {
  jest.mocked(getConnectorSettings).mockResolvedValue({ syncEnabled: false } as Awaited<ReturnType<typeof getConnectorSettings>>);
  expect(await accessiblePanels('id')).toEqual({ status: 'disabled', panels: [] });
  expect(accessRequest).not.toHaveBeenCalled();
  jest.mocked(getConnectorSettings).mockResolvedValue({ syncEnabled: true } as Awaited<ReturnType<typeof getConnectorSettings>>);
  jest.mocked(accessRequest).mockResolvedValue(json({ switchable: false }));
  expect(await accessiblePanels('id')).toEqual({ status: 'unavailable', panels: [] });
});
