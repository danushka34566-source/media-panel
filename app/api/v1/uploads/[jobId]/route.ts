import { desktopRequest, desktopResponse, desktopUser, getJobId, readDesktopJson } from '@/access/uploads/http';
import { cancelJob, readJob, updateJobDetails } from '@/access/uploads/jobs';
import { revalidateMedia } from '@/media/cache';
import { detailsUpdate } from '@/access/uploads/details';

type Context = { params: Promise<{ jobId: string }> };

export function PATCH(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const result = await updateJobDetails(user.id, await getJobId(context), await readDesktopJson(request, detailsUpdate));
    if (result.mediaId) revalidateMedia(result.mediaId);
    return desktopResponse(result);
  });
}

export function GET(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    return desktopResponse(await readJob(user.id, await getJobId(context)));
  });
}

export function DELETE(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    await cancelJob(user.id, await getJobId(context));
    return new Response(null, { status: 204 });
  });
}
