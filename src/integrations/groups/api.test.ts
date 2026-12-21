/** @jest-environment node */
import { integrationRequest } from '@/integrations/api';
import { integrationGroups } from './groups';
import { projectUser, projectJson } from '@/integrations/authorization/http';
import { metadataSync } from '@/integrations/metadata/metadata';
import { UploadError } from '@/access/uploads/jobs';

jest.mock('@/integrations/authorization/http', () => ({ projectUser: jest.fn(), projectJson: jest.fn() }));
jest.mock('./groups', () => ({ integrationGroups: jest.fn() }));
jest.mock('@/integrations/metadata/metadata', () => ({
  metadataLimits: { performers: { maxItems: 128, maxLength: 80 }, requestBodyBytes: 1_000_000 },
  metadataSync: {}, syncAssetMetadata: jest.fn(async () => ({ revision: 1 })),
}));
jest.mock('@/integrations/uploads/bindings', () => ({
  projectBinding: jest.fn(async () => ({ asset_id: 'asset' })),
  bindingGuard: jest.fn(() => jest.fn()),
  createAsset: jest.fn(async () => ({})), assetInput: {},
}));
jest.mock('@/integrations/tracking/events', () => ({}));
jest.mock('@/platforms/postgres', () => ({}));
jest.mock('@/media/cache', () => ({ revalidateAllKeysAndPaths: jest.fn() }));
jest.mock('@/processing/orchestrator', () => ({}));
jest.mock('@/media/reference-code', () => ({ referenceCodeActionError: () => undefined }));
jest.mock('@/access/uploads/jobs', () => ({
  UploadError: class extends Error {
    constructor(readonly status: number, readonly code: string, message: string) {
      super(message);
    }
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(projectUser).mockResolvedValue({ id: 'owner', clientId: 'client',
    grantId: 'grant', installationId: 'panel', dashboard: 'https://dashboard.example.test', name: 'App' });
  jest.mocked(integrationGroups).mockResolvedValue({ revision: 7, groups: [] });
  jest.mocked(projectJson).mockResolvedValue({});
});

it('authenticates group discovery with metadata scope and disables caching', async () => {
  const request = new Request('https://panel.test/api/v1/integrations/groups');
  const result = await integrationRequest(request, ['groups']);
  expect(projectUser).toHaveBeenCalledWith(request, 'media:metadata');
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ revision: 7, groups: [] });
});

it.each([401, 403, 428])('never reads the catalog when authorization fails (%s)', async status => {
  jest.mocked(projectUser).mockRejectedValue(new UploadError(status,
    'access_revoked', 'Denied'));
  const result = await integrationRequest(new Request('https://panel.test/groups'), ['groups']);
  expect(result.status).toBe(status);
  expect(integrationGroups).not.toHaveBeenCalled();
});

it('advertises discovery and group revision requirements without leaking a catalog', async () => {
  const result = await integrationRequest(new Request('https://panel.test/capabilities'), ['capabilities']);
  const data = await result.json();
  expect(data.endpoints.groups).toBe('/api/v1/integrations/groups');
  expect(data.metadataFields).toContain('customGroups');
  expect(data.customGroups.catalogRevisionField).toBe('groupCatalogRevision');
  expect(data.metadataLimits.performers).toEqual({ maxItems: 128, maxLength: 80 });
  expect(data.metadataLimits.requestBodyBytes).toBe(1_000_000);
  expect(integrationGroups).not.toHaveBeenCalled();
  expect(projectUser).not.toHaveBeenCalled();
});

it('uses the one-million-byte budget only for metadata PATCH', async () => {
  const id = '741b7263-b4c7-4d48-9f6a-c6d5e4e8999a';
  const metadata = new Request(`https://panel.test/uploads/${id}/metadata`, {
    method: 'PATCH', headers: { 'x-nileframe-generation': '1' },
  });
  expect((await integrationRequest(metadata, ['uploads', id, 'metadata'])).status)
    .toBe(200);
  expect(projectJson).toHaveBeenLastCalledWith(metadata, metadataSync, 1_000_000);
  const upload = new Request('https://panel.test/uploads', { method: 'POST' });
  expect((await integrationRequest(upload, ['uploads'])).status).toBe(201);
  expect(jest.mocked(projectJson).mock.calls.at(-1)).toHaveLength(2);
});

it('does not expose an operation to create groups', async () => {
  const result = await integrationRequest(new Request('https://panel.test/groups',
    { method: 'POST' }), ['groups']);
  expect(result.status).toBe(404);
  expect(integrationGroups).not.toHaveBeenCalled();
});
