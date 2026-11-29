import { NextRequest, NextResponse } from 'next/server';
import { isSessionAuthorized } from '@/auth/api';
import {
  DRIVE_STORAGE_BASE_URL,
  driveCreatePresignedDownload,
  driveKeyFromUrl,
  driveObjectExists,
  isUrlFromDrive,
} from '@/platforms/storage/drive-gateway';
import {
  isHlsManifestUrl,
  rewriteDriveHlsManifest,
} from '@/media/full-video-bridge';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = {
  'cache-control': 'no-store, private',
  'x-content-type-options': 'nosniff',
};
const SIGNED_URL_TTL_MS = 5 * 60 * 60 * 1000;
// The player renews five minutes before expiry. Allow for transport and
// clock differences so that a renewal receives a fresh delivery URL.
const SIGNED_URL_REUSE_MARGIN_MS = 6 * 60 * 1000;
const MAX_SIGNED_DOWNLOADS = 512;
const signedDownloads = new Map<string, {
  expiresAt: number
  value: Promise<{ url: string }>
}>();

const getSignedDownload = (key: string, downloadName?: string, refresh = false) => {
  const cacheKey = downloadName ? `${key}\u0000${downloadName}` : key;
  const cached = signedDownloads.get(cacheKey);
  if (!refresh && cached && cached.expiresAt > Date.now() + SIGNED_URL_REUSE_MARGIN_MS) {
    return cached;
  }
  const value = driveCreatePresignedDownload(key, { downloadName });
  const signedDownload = {
    value,
    expiresAt: Date.now() + SIGNED_URL_TTL_MS,
  };
  signedDownloads.set(cacheKey, signedDownload);
  if (signedDownloads.size > MAX_SIGNED_DOWNLOADS) {
    const oldest = signedDownloads.keys().next();
    if (!oldest.done) { signedDownloads.delete(oldest.value); }
  }
  void value.catch(() => {
    if (signedDownloads.get(cacheKey)?.value === value) {
      signedDownloads.delete(cacheKey);
    }
  });
  return signedDownload;
};

const requestedDownloadName = (request: NextRequest) => {
  if (request.nextUrl.searchParams.get('download') !== '1') {
    return undefined;
  }
  const value = request.nextUrl.searchParams.get('filename')
    ?.replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '-')
    .trim();
  return value ? value.slice(0, 220) : undefined;
};

const requestUrl = (request: NextRequest) => {
  const raw = request.nextUrl.searchParams.get('url');
  if (!raw) { return undefined; }
  try {
    return new URL(raw, DRIVE_STORAGE_BASE_URL || request.nextUrl.origin);
  } catch { return undefined; }
};

export async function GET(request: NextRequest) {
  if (!await isSessionAuthorized('view')) {
    return NextResponse.json({ error: 'Unauthorized media request' }, {
      status: 401,
      headers: NO_STORE_HEADERS,
    });
  }

  const sourceUrl = requestUrl(request);
  if (!sourceUrl || !isUrlFromDrive(sourceUrl.toString())) {
    return NextResponse.json({ error: 'Invalid Drive media URL' }, {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  try {
    const key = driveKeyFromUrl(sourceUrl.toString());
    const signed = await getSignedDownload(
      key,
      requestedDownloadName(request),
      request.nextUrl.searchParams.has('refresh'),
    ).value;
    if (!isHlsManifestUrl(sourceUrl.toString())) {
      return NextResponse.redirect(signed.url, {
        status: 302,
        headers: NO_STORE_HEADERS,
      });
    }

    const upstream = await fetch(signed.url, { cache: 'no-store' });
    if (!upstream.ok) {
      return NextResponse.json({ error: 'Drive media manifest unavailable' }, {
        status: upstream.status === 404 ? 404 : 502,
        headers: NO_STORE_HEADERS,
      });
    }
    const manifest = await upstream.text();
    return new NextResponse(
      rewriteDriveHlsManifest(manifest, sourceUrl.toString()),
      {
        status: 200,
        headers: {
          ...NO_STORE_HEADERS,
          'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
        },
      },
    );
  } catch (error) {
    console.error('Unable to proxy Drive full-video media', error);
    return NextResponse.json({ error: 'Unable to load Drive media' }, {
      status: 502,
      headers: NO_STORE_HEADERS,
    });
  }
}

// Warm the signed URL without transferring video bytes. GET still performs
// authorization on every playback request before returning the redirect.
export async function HEAD(request: NextRequest) {
  if (!await isSessionAuthorized('view')) {
    return new NextResponse(null, { status: 401, headers: NO_STORE_HEADERS });
  }
  const sourceUrl = requestUrl(request);
  if (!sourceUrl || !isUrlFromDrive(sourceUrl.toString())) {
    return new NextResponse(null, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const key = driveKeyFromUrl(sourceUrl.toString());
    if (request.nextUrl.searchParams.get('verify') === '1' &&
      !await driveObjectExists(key)) {
      return new NextResponse(null, { status: 404, headers: NO_STORE_HEADERS });
    }
    const signedDownload = getSignedDownload(
      key,
      requestedDownloadName(request),
      request.nextUrl.searchParams.has('refresh'),
    );
    const signed = await signedDownload.value;
    return new NextResponse(null, {
      status: 204,
      headers: {
        ...NO_STORE_HEADERS,
        // The browser can use this already-authorized, short-lived URL for
        // the first media request, eliminating a second panel redirect.
        'x-media-signed-download': signed.url,
        'x-media-signed-download-expires-at': `${signedDownload.expiresAt}`,
      },
    });
  } catch (error) {
    console.error('Unable to warm Drive full-video media', error);
    return new NextResponse(null, { status: 502, headers: NO_STORE_HEADERS });
  }
}
