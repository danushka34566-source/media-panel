import { z } from 'zod';
import { removePasskey, renamePasskey } from '@/auth/passkeys';
import { passkeyId, passkeyJson, passkeyName, passkeyReply, passkeyRoute, passkeyUser } from '@/auth/passkey-http';

type Context = { params: Promise<{ id: string }> };
export function PATCH(request: Request, context: Context) {
  return passkeyRoute(request, async () => {
    await renamePasskey((await passkeyUser()).id,await passkeyId(context),(await passkeyJson(request,z.object({ name: passkeyName }))).name);
    return passkeyReply({ updated: true });
  });
}
export function DELETE(request: Request, context: Context) {
  return passkeyRoute(request, async () => {
    await removePasskey((await passkeyUser()).id,await passkeyId(context));
    return passkeyReply({ removed: true });
  });
}
