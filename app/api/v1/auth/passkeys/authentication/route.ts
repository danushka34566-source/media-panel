import { auth } from '@/auth/server';
import { beginPasskeyAuthentication } from '@/auth/passkeys';
import { passkeyBinding, passkeyReply, passkeyRoute } from '@/auth/passkey-http';

export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const session = await auth();
    const expectedUser = session?.user?.status === 'active' ? session.user.id : undefined;
    return passkeyReply(await beginPasskeyAuthentication(await passkeyBinding(rp,true),rp,expectedUser));
  });
}
