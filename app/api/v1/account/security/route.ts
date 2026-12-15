import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import {
  passkeyBinding,
  passkeyJson,
  passkeyReply,
  passkeyRoute,
  passkeyUser,
} from '@/auth/passkey-http';
import {
  changeProfileSecurity,
  profileSecurityState,
} from '@/auth/profile-security';
import { securityIntents } from '@/auth/profile-types';

export function GET(request: Request) {
  return passkeyRoute(request, async (rp) =>
    passkeyReply(await profileSecurityState(await passkeyUser(), rp)),
  );
}
const input = z.object({
  intent: z.enum(securityIntents),
  proof: z.string().max(128),
  stage: z.enum(['prepare', 'confirm', 'remove', 'disconnect']).optional(),
  values: z.record(z.string(), z.unknown()),
});
export function PATCH(request: Request) {
  return passkeyRoute(request, async (rp) => {
    const data = await passkeyJson(request, input);
    const result = await changeProfileSecurity(
      await passkeyUser(),
      await passkeyBinding(rp, false, false),
      rp,
      data,
    );
    if ('saved' in result || 'disconnected' in result)
      revalidatePath('/profile');
    return passkeyReply(result, 'error' in result ? 400 : 200);
  });
}
