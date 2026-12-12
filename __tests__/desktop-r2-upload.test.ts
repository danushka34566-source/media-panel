/** @jest-environment node */

import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { S3Client } from '@aws-sdk/client-s3';
import { createMultipart, finalizeAsset, grantPart } from '@/access/uploads/storage';
import { cloudflareR2Client } from '@/platforms/storage/cloudflare-r2';

jest.mock('../src/app/config', () => ({
  CURRENT_STORAGE: 'cloudflare-r2',
  HAS_CLOUDFLARE_R2_STORAGE: true,
  HAS_DRIVE_STORAGE: false,
}));
jest.mock('../src/platforms/storage/cloudflare-r2', () => ({
  CLOUDFLARE_R2_BASE_URL_PUBLIC: 'https://media.example.test',
  cloudflareR2Client: jest.fn(),
}));
jest.mock('../src/platforms/storage/drive-gateway', () => ({}));

const bucket = 'fixture-library';
const previousBucket = process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET;
const md5 = (bytes: Buffer) => createHash('md5').update(bytes).digest('base64');
const objects = new Map<string, Buffer>();
const multipart = new Map<string, { bytes: Buffer; etag: string }>();
let server: Server;
let completions: number;

beforeAll(async () => {
  process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET = bucket;
  server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://127.0.0.1');
    const key = url.pathname.slice(bucket.length + 2);
    if (request.method === 'HEAD') {
      const bytes = objects.get(key);
      response.writeHead(bytes ? 200 : 404, bytes ? { 'Content-Length': bytes.length } : {});
      return response.end();
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);

    if (request.method === 'POST' && url.searchParams.has('uploads')) {
      response.setHeader('Content-Type', 'application/xml');
      return response.end('<InitiateMultipartUploadResult><UploadId>fixture-id</UploadId></InitiateMultipartUploadResult>');
    }
    if (request.method === 'PUT') {
      if (url.searchParams.has('x-amz-sdk-checksum-algorithm') ||
          request.headers['content-md5'] !== md5(bytes)) {
        response.writeHead(400);
        return response.end();
      }
      const number = url.searchParams.get('partNumber');
      if (number) {
        const etag = `"part-${number}"`;
        multipart.set(number, { bytes, etag });
        response.setHeader('ETag', etag);
      } else {
        objects.set(key, bytes);
      }
      return response.end();
    }
    if (request.method === 'POST' && url.searchParams.has('uploadId')) {
      const parts = [...multipart].sort(([first], [second]) => Number(first) - Number(second));
      if (!parts.every(([, part]) => bytes.toString().includes(part.etag.replaceAll('"', '')))) {
        response.writeHead(400);
        return response.end();
      }
      completions++;
      objects.set(key, Buffer.concat(parts.map(([, part]) => part.bytes)));
      response.setHeader('Content-Type', 'application/xml');
      return response.end('<CompleteMultipartUploadResult><ETag>"completed"</ETag></CompleteMultipartUploadResult>');
    }
    response.writeHead(404);
    return response.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  jest.mocked(cloudflareR2Client).mockImplementation(options => new S3Client({
    endpoint: `http://127.0.0.1:${port}`,
    region: 'auto',
    forcePathStyle: true,
    credentials: { accessKeyId: 'fixture-key', secretAccessKey: 'fixture-secret' },
    ...options,
  }));
});

afterAll(async () => {
  if (previousBucket === undefined) delete process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET;
  else process.env.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET = previousBucket;
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

function verifyGrant(grant: Awaited<ReturnType<typeof grantPart>>, checksum: string) {
  const signed = new URL(grant.url);
  expect(signed.searchParams.get('X-Amz-Expires')).toBe('900');
  expect(signed.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual(expect.arrayContaining(['content-length', 'content-md5']));
  expect(signed.searchParams.has('x-amz-checksum-crc32')).toBe(false);
  expect(signed.searchParams.has('x-amz-sdk-checksum-algorithm')).toBe(false);
  expect(grant.headers['Content-MD5']).toBe(checksum);
}

test('signs the actual single-part payload checksum and verifies the finalized bytes', async () => {
  const bytes = Buffer.from('fixture photo data');
  const asset = { key: 'desktop/photo.png', mime: 'image/png', size: bytes.length };
  const checksum = md5(bytes);
  const grant = await grantPart('cloudflare-r2', asset, undefined, checksum);
  verifyGrant(grant, checksum);
  expect(grant.headers['Content-Type']).toBe('image/png');
  const corrupted = Buffer.alloc(bytes.length);
  const send = (body: Buffer) => fetch(grant.url, { method: 'PUT', headers: grant.headers, body: Uint8Array.from(body) });
  expect((await send(corrupted)).status).toBe(400);
  expect(await finalizeAsset('cloudflare-r2', asset, undefined, [])).toBeUndefined();
  expect((await send(bytes)).status).toBe(200);
  expect(await finalizeAsset('cloudflare-r2', asset, undefined, [])).toEqual({
    size: bytes.length, url: 'https://media.example.test/desktop/photo.png',
  });
  expect(objects.get(asset.key)).toEqual(bytes);
});

test('transfers checksummed multipart bytes and completes at most once', async () => {
  const payload = [Buffer.from('video part one'), Buffer.from('video part two')];
  const complete = Buffer.concat(payload);
  const asset = { key: 'desktop/video.mp4', mime: 'video/mp4', size: complete.length };
  const uploadId = await createMultipart('cloudflare-r2', asset);
  const receipts = await Promise.all(payload.map(async (body, index) => {
    const checksum = md5(body);
    const partNumber = index + 1;
    const grant = await grantPart('cloudflare-r2', asset, { uploadId, partNumber, size: body.length }, checksum);
    verifyGrant(grant, checksum);
    const sent = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: Uint8Array.from(body) });
    expect(sent.status).toBe(200);
    return { partNumber, etag: sent.headers.get('etag')! };
  }));
  completions = 0;
  expect(await finalizeAsset('cloudflare-r2', asset, uploadId, receipts)).toMatchObject({ size: complete.length });
  expect(await finalizeAsset('cloudflare-r2', asset, uploadId, receipts)).toMatchObject({ size: complete.length });
  expect(objects.get(asset.key)).toEqual(complete);
  expect(completions).toBe(1);
});
