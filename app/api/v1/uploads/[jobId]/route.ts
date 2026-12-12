import { desktopRequest, desktopResponse, desktopUser, getJobId } from '@/access/uploads/http';
import { cancelJob, readJob } from '@/access/uploads/jobs';

type Context = { params: Promise<{ jobId: string }> };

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
