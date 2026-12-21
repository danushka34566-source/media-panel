/** @jest-environment node */
import { projectJson } from './http';
import { metadataSync, metadataLimits } from '@/integrations/metadata/metadata';

jest.mock('@/auth/server', () => ({}));
jest.mock('@/auth/session', () => ({}));
jest.mock('@/auth/permissions', () => ({}));
jest.mock('@/auth/users', () => ({}));
jest.mock('@/access/enrollment', () => ({}));
jest.mock('@/access/settings', () => ({}));
jest.mock('@/access/uploads/storage', () => ({}));
jest.mock('@/platforms/postgres', () => ({}));
jest.mock('@/integrations/schema', () => ({}));
jest.mock('@/integrations/uploads/bindings', () => ({}));
jest.mock('@/media/reference-code-configuration', () => ({}));
jest.mock('@/groups/server', () => ({}));
jest.mock('@/access/uploads/jobs', () => ({
  UploadError: class extends Error {
    constructor(readonly status: number, readonly code: string, message: string) {
      super(message);
    }
  },
}));

const base = () => ({
  requestId: '741b7263-b4c7-4d48-9f6a-c6d5e4e8999a', revision: 0, patch: {},
  projectData: { padding: '' },
});
function bodyAtBytes(size: number) {
  const value = base();
  const overhead = Buffer.byteLength(JSON.stringify(value));
  value.projectData.padding = 'x'.repeat(size - overhead);
  return JSON.stringify(value);
}
const request = (body: string, contentLength?: number) => new Request(
  'https://panel.test/api/v1/integrations/uploads/example/metadata', {
    method: 'PATCH', body, headers: { 'content-type': 'application/json',
      ...(contentLength === undefined ? {} : { 'content-length': String(contentLength) }) },
  },
);

it('accepts a source graph above 128k with 128 names and 1024 identities', async () => {
  const performers = Array.from({ length: 128 }, (_, i) => `Credited person ${i}`);
  const cast = Array.from({ length: 1024 }, (_, i) => ({
    id: `provider-person-${i}`, name: `Credited person ${i % 128}`,
    biography: 'Source details '.repeat(15),
  }));
  const body = JSON.stringify({ ...base(), patch: { performers }, projectData: { cast } });
  expect(Buffer.byteLength(body)).toBeGreaterThan(128000);
  expect(Buffer.byteLength(body)).toBeLessThan(1_000_000);
  const result = await projectJson(request(body), metadataSync, metadataLimits.requestBodyBytes);
  expect(result.patch.performers).toEqual(performers);
  expect(result.projectData?.cast).toEqual(cast);
});

it('accepts exactly one million bytes for metadata', async () => {
  const body = bodyAtBytes(1_000_000);
  expect(Buffer.byteLength(body)).toBe(1_000_000);
  const result = await projectJson(request(body), metadataSync, metadataLimits.requestBodyBytes);
  expect(result.projectData?.padding).toBe(base().projectData.padding +
    'x'.repeat(1_000_000 - Buffer.byteLength(JSON.stringify(base()))));
});

it.each([undefined, 1, 1_000_001])('rejects over-budget streamed metadata even with content-length %s', async length => {
  await expect(projectJson(request(bodyAtBytes(1_000_001), length),
    metadataSync, metadataLimits.requestBodyBytes))
    .rejects.toMatchObject({ status: 400, code: 'invalid_request' });
});

it('keeps the default 128k boundary for all callers without an override', async () => {
  await expect(projectJson(request(bodyAtBytes(128000)), metadataSync)).resolves.toBeDefined();
  await expect(projectJson(request(bodyAtBytes(128001)), metadataSync))
    .rejects.toMatchObject({ status: 400, code: 'invalid_request' });
});

it('measures UTF-8 bytes rather than character count', async () => {
  const body = JSON.stringify({ ...base(), projectData: { padding: '🙂'.repeat(40000) } });
  expect(body.length).toBeLessThan(128000);
  expect(Buffer.byteLength(body)).toBeGreaterThan(128000);
  await expect(projectJson(request(body), metadataSync))
    .rejects.toMatchObject({ status: 400, code: 'invalid_request' });
  await expect(projectJson(request(body), metadataSync, metadataLimits.requestBodyBytes))
    .resolves.toBeDefined();
});

it('continues rejecting invalid schemas and non-JSON content', async () => {
  const invalid = JSON.stringify({ ...base(), patch: { performers: Array(129).fill('Person') } });
  await expect(projectJson(request(invalid), metadataSync, metadataLimits.requestBodyBytes))
    .rejects.toMatchObject({ status: 400, code: 'invalid_request' });
  await expect(projectJson(new Request('https://panel.test/metadata', {
    method: 'PATCH', headers: { 'content-type': 'text/plain' }, body: '{}',
  }), metadataSync, metadataLimits.requestBodyBytes))
    .rejects.toMatchObject({ status: 415, code: 'invalid_request' });
});
