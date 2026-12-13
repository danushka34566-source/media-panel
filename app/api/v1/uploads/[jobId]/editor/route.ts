import { z } from 'zod';
import { desktopRequest, desktopResponse, desktopUser, getJobId, readDesktopJson } from '@/access/uploads/http';
import { openJobEditor } from '@/access/uploads/jobs';

export function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const { revision } = await readDesktopJson(request, z.object({ revision: z.number().int().nonnegative() }));
    return desktopResponse(await openJobEditor(user.id, await getJobId(context), revision));
  });
}
