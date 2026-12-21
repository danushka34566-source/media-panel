import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import { revalidateAllKeysAndPaths, revalidateMedia } from '@/media/cache';
import { getProcessingConnectionSettingsSafe } from '@/processing/connection-settings';
import { notifyProcessingWork } from '@/processing/github/notify';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const bearer = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const connection = await getProcessingConnectionSettingsSafe();
  if (
    !await isAutomationApiAuthorized(req) &&
    (!connection.orchestratorSharedSecret ||
      bearer !== connection.orchestratorSharedSecret)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as {
    photoId?: string
    immediateMedia?: boolean
  };
  const photoId = body.photoId?.trim();

  if (photoId) {
    revalidateMedia(photoId);
  } else {
    revalidateAllKeysAndPaths(body.immediateMedia === true);
  }

  notifyProcessingWork();
  return NextResponse.json({ ok: true, photoId: photoId || null });
}
