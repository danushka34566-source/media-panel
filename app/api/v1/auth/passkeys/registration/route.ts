import { beginPasskeyRegistration } from '@/auth/passkeys';
import { passkeyBinding, passkeyReply, passkeyRoute, passkeyUser } from '@/auth/passkey-http';
import { assertProfileGrant } from '@/auth/profile-security';

export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const user = await passkeyUser();
    const binding=await passkeyBinding(rp,true);
    await assertProfileGrant(user,binding,rp,'passkeys',request.headers.get('x-profile-proof') ?? '');
    return passkeyReply(await beginPasskeyRegistration(user,binding,rp));
  });
}
