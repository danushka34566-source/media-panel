import { z } from 'zod';
import type { AuthenticationResponseJSON } from 'simplewebauthn-server';
import {
  passkeyBinding,
  passkeyJson,
  passkeyReply,
  passkeyResponseShape,
  passkeyRoute,
  passkeyUser,
} from '@/auth/passkey-http';
import {
  authorizeProfileChange,
  beginProfileVerification,
  verifyProfileIdentity,
} from '@/auth/profile-security';
import { securityIntents } from '@/auth/profile-types';

const start = z.object({
  intent: z.enum(securityIntents),
  method: z.enum(['passkey', 'authenticator', 'email', 'sms']).optional(),
});
const verify = z.object({
  id: z.uuid(),
  code: z.string().max(1024).optional(),
  response: passkeyResponseShape.optional(),
});
export function POST(request: Request) {
  return passkeyRoute(request, async (rp) => {
    const data = await passkeyJson(request, start);
    const user = await passkeyUser(),
      binding = await passkeyBinding(rp, true, false);
    return passkeyReply(
      data.method
        ? await beginProfileVerification(
            user,
            binding,
            rp,
            data.intent,
            data.method,
          )
        : await authorizeProfileChange(user, binding, rp, data.intent),
    );
  });
}
export function PATCH(request: Request) {
  return passkeyRoute(request, async (rp) => {
    const data = await passkeyJson(request, verify);
    return passkeyReply(
      await verifyProfileIdentity(
        await passkeyUser(),
        await passkeyBinding(rp, false, false),
        rp,
        {
          ...data,
          response: data.response as AuthenticationResponseJSON | undefined,
        },
      ),
    );
  });
}
