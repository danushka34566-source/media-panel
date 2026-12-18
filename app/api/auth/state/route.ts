import { NextResponse } from 'next/server';
import { getAuthAction } from '@/auth/actions';
import { getSiteAccessSettings } from '@/auth/site-access';
import { isPathProtected } from '@/app/path';
import { isPathAllowedWithoutSessionInPrivateMode } from '@/auth/site-access-routes';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request?: Request) {
  try {
    const session = await getAuthAction();
    let required = false;
    const pathname = request?.headers.get('X-Panel-Path');
    if (!session?.user?.id && pathname?.startsWith('/') && !pathname.startsWith('//')) {
      const settings = await getSiteAccessSettings();
      required = isPathProtected(pathname) || (settings.siteVisibility === 'private' &&
        !isPathAllowedWithoutSessionInPrivateMode(pathname, settings.newRegistrationsEnabled));
    }
    return NextResponse.json(session, {
      headers: { ...headers, 'X-Panel-Session-Required': required ? '1' : '0' },
    });
  } catch {
    return NextResponse.json({ error: 'Could not load session' }, { status: 503, headers });
  }
}
