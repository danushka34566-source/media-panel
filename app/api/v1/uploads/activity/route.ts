import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import { getPanelOrigin } from '@/access/config';
import { desktopRequest, desktopResponse, desktopUser, readDesktopJson } from '@/access/uploads/http';
import { UploadError } from '@/access/uploads/jobs';
import { activityReport, activityDismissal, dismissUploadActivity, listUploadActivity, reportUploadActivity } from '@/access/uploads/activity';

async function actor(request: Request) {
  if (request.headers.get('x-nileframe-desktop') === '1') return desktopUser(request);
  const session = await auth();
  if (!isVerifiedSession(session)) throw new UploadError(401, 'sign_in_required', 'Sign in to view uploads.');
  if (!hasCapability(session.user.role, 'upload')) throw new UploadError(403, 'upload_unavailable', 'Uploads are unavailable for this account.');
  if (request.method !== 'GET') {
    if (!getPanelOrigin() || request.headers.get('origin') !== getPanelOrigin() ||
        (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) {
      throw new UploadError(403, 'invalid_origin', 'Open uploads directly on the panel.');
    }
    if (request.headers.get('x-panel-account') !== session.user.id) throw new UploadError(409, 'account_changed', 'The panel account changed.');
  }
  return session.user;
}

export function GET(request: Request) {
  return desktopRequest(async () => {
    const user = await actor(request);
    return desktopResponse({ accountId: user.id, entries: await listUploadActivity(user.id) });
  });
}

export function POST(request: Request) {
  return desktopRequest(async () => {
    const user = await actor(request);
    const { entries } = await readDesktopJson(request, activityReport);
    await reportUploadActivity(user.id, entries, request.headers.get('x-nileframe-desktop') === '1');
    return desktopResponse({ ok: true });
  });
}

export function DELETE(request: Request) {
  return desktopRequest(async () => {
    const user = await actor(request);
    const { entries } = await readDesktopJson(request, activityDismissal);
    await dismissUploadActivity(user.id, entries);
    return desktopResponse({ ok: true });
  });
}
