import { z } from 'zod';
import { removePasskey, renamePasskey } from '@/auth/passkeys';
import { passkeyId, passkeyJson, passkeyName, passkeyReply, passkeyRoute, passkeyUser } from '@/auth/passkey-http';
import { passkeyBinding } from '@/auth/passkey-http';
import { checkRemainingFactors, withProfileGrant } from '@/auth/profile-security';

type Context = { params: Promise<{ id: string }> };
export function PATCH(request: Request, context: Context) {
  return passkeyRoute(request, async rp => {
    const user=await passkeyUser(),id=await passkeyId(context),data=await passkeyJson(request,z.object({name:passkeyName}));
    await withProfileGrant(user,await passkeyBinding(rp),rp,'passkeys',request.headers.get('x-profile-proof') ?? '',client=>renamePasskey(user.id,id,data.name,client));
    return passkeyReply({ updated: true });
  });
}
export function DELETE(request: Request, context: Context) {
  return passkeyRoute(request, async rp => {
    const user=await passkeyUser(),id=await passkeyId(context);
    await withProfileGrant(user,await passkeyBinding(rp),rp,'passkeys',request.headers.get('x-profile-proof') ?? '',async client=>{
      await checkRemainingFactors(user,rp,'passkey',client,id);
      await removePasskey(user.id,id,client);
    });
    return passkeyReply({ removed: true });
  });
}
