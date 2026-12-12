import { after } from 'next/server';
import { revalidateAllKeysAndPaths } from '@/media/cache';
import { desktopRequest, desktopResponse, desktopUser, getJobId, readDesktopJson } from '@/access/uploads/http';
import { processorChoice, registerJob } from '@/access/uploads/jobs';
import { triggerProcessingOrchestrator } from '@/processing/orchestrator';

type Context = { params: Promise<{ jobId: string }> };

export function POST(request: Request, context: Context) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const choice = request.headers.has('content-type') ||
      Number(request.headers.get('content-length') ?? 0) > 0
      ? await readDesktopJson(request, processorChoice) : {};
    const result = await registerJob(user.id, await getJobId(context), choice.deviceId);
    revalidateAllKeysAndPaths();
    if (result.processing) {
      after(() => triggerProcessingOrchestrator().catch(() => {
        console.warn('Desktop video is queued for a dedicated processor.');
      }));
    }
    return desktopResponse(result);
  });
}
