import { z } from 'zod';
import { desktopRequest, desktopResponse, desktopUser, readDesktopJson } from '@/access/uploads/http';
import { registerProcessorDevice, revokeProcessorDevice } from '@/access/processor-devices';
import { getProcessingTransport, supportsProcessorDevices } from '@/processing/transport';

const requestShape = z.object({ name: z.string().trim().min(1).max(100) });
const removal = z.object({ id: z.uuid() });

export function POST(request: Request) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const { name } = await readDesktopJson(request, requestShape);
    const transport = await getProcessingTransport();
    if (!await supportsProcessorDevices(transport)) {
      return desktopResponse({
        code: 'processor_unavailable', error: 'Enable video processing and update the connected orchestrator before adding a local processor.',
      }, 409);
    }
    const device = await registerProcessorDevice(user.id, name);
    if (!device) return desktopResponse({ code: 'processor_limit', error: 'Too many processor devices are active.' }, 429);
    return desktopResponse(device, 201);
  });
}

export function DELETE(request: Request) {
  return desktopRequest(async () => {
    const user = await desktopUser(request);
    const { id } = await readDesktopJson(request, removal);
    await revokeProcessorDevice(user.id, id);
    return new Response(null, { status: 204 });
  });
}
