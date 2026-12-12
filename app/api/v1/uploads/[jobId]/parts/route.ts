import { desktopRequest, desktopResponse, desktopUser, getJobId, readDesktopJson } from '@/access/uploads/http';
import { partRequest, signPart } from '@/access/uploads/jobs';

type Context = { params: Promise<{ jobId: string }> };

export function POST(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const part = await readDesktopJson(request, partRequest);
    return desktopResponse(await signPart(user.id, await getJobId(context), part));
  });
}
