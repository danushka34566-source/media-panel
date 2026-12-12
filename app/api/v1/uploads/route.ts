import { desktopRequest, desktopResponse, desktopUser, readDesktopJson } from '@/access/uploads/http';
import { createJob, newUpload } from '@/access/uploads/jobs';

export function POST(request: Request) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    return desktopResponse(await createJob(user.id, await readDesktopJson(request, newUpload)), 201);
  });
}
