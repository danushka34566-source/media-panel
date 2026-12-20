import { z } from 'zod';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { hasCapability } from '@/auth/permissions';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { readBoundedJson } from '@/access/request';
import { UploadError } from './jobs';
import { desktopUploadStorage } from './storage';
import { MEDIA_REFERENCE_CODE_CONFLICT, referenceCodeActionError } from '@/media/reference-code';

const headers = { 'Cache-Control': 'no-store' };

export function desktopResponse(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

export async function desktopUser(request: Request, canUpload = true) {
  const config = await getAccessConfig();
  if (!config || request.headers.get('x-nileframe-desktop') !== '1') {
    throw new UploadError(404, 'api_unavailable', 'Desktop access is unavailable.');
  }
  if (!['GET','HEAD'].includes(request.method) && request.headers.has('origin') && request.headers.get('origin') !== config.panel) {
    throw new UploadError(403, 'invalid_origin', 'Open this editor from the connected panel.');
  }
  const session = await auth();
  const settings = await getConnectorSettings();
  if (!settings.syncEnabled) throw new UploadError(404, 'api_unavailable', 'Desktop access is paused.');
  if (!isVerifiedSession(session)) {
    throw new UploadError(401, 'sign_in_required', 'Complete panel sign-in first.');
  }
  if (canUpload && request.headers.get('x-panel-account') !== session.user.id) {
    throw new UploadError(409, 'account_changed', 'Reopen the panel to confirm the current account.');
  }
  if (canUpload && (!hasCapability(session.user.role, 'upload') || !await desktopUploadStorage())) {
    throw new UploadError(403, 'upload_unavailable', 'Desktop uploads are unavailable for this account.');
  }
  return session.user;
}

export async function desktopRequest(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    const referenceError = referenceCodeActionError(error);
    if (referenceError) {
      const conflict = referenceError === MEDIA_REFERENCE_CODE_CONFLICT;
      return desktopResponse({
        code: conflict ? 'reference_code_conflict' : 'invalid_reference_code',
        error: referenceError,
      }, conflict ? 409 : 400);
    }
    if (error instanceof UploadError) {
      return desktopResponse({ code: error.code, error: error.message }, error.status);
    }
    console.warn('Desktop API request failed', error instanceof Error ? error.name : 'Unknown error');
    return desktopResponse({ code: 'request_failed', error: 'The panel could not complete the request.' }, 503);
  }
}

export async function readDesktopJson<T>(request: Request, shape: z.ZodType<T>): Promise<T> {
  const result = shape.safeParse(await readBoundedJson(request, 128_000));
  if (!result.success) throw new UploadError(400, 'invalid_request', 'Some upload fields are invalid.');
  return result.data;
}

export async function getJobId(context: { params: Promise<{ jobId: string }> }) {
  const id = z.uuid().safeParse((await context.params).jobId);
  if (!id.success) throw new UploadError(404, 'upload_unknown', 'Upload not found.');
  return id.data;
}
