import { beginPasskeyRegistration } from '@/auth/passkeys';
import { passkeyBinding, passkeyReply, passkeyRoute, passkeyUser } from '@/auth/passkey-http';

export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const user = await passkeyUser();
    return passkeyReply(await beginPasskeyRegistration(user,await passkeyBinding(rp,true),rp));
  });
}
