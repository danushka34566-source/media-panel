import { getUserPasskeys } from '@/auth/passkeys';
import { MAX_PASSKEYS } from '@/auth/passkey-types';
import { passkeyReply, passkeyRoute, passkeyUser } from '@/auth/passkey-http';

export function GET(request: Request) {
  return passkeyRoute(request, async () => passkeyReply({ passkeys: await getUserPasskeys((await passkeyUser()).id), maximum: MAX_PASSKEYS }));
}
