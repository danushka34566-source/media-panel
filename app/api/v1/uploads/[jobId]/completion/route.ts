import { desktopRequest, desktopResponse, desktopUser, getJobId, readDesktopJson } from '@/access/uploads/http';
import { completeJob, registration } from '@/access/uploads/jobs';

type Context = { params: Promise<{ jobId: string }> };

export function POST(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const result = await completeJob(user.id, await getJobId(context), await readDesktopJson(request, registration));
    return desktopResponse(result);
  });
}
