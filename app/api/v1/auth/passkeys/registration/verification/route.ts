import { z } from 'zod';
import type { RegistrationResponseJSON } from 'simplewebauthn-server';
import { finishPasskeyRegistration } from '@/auth/passkeys';
import { passkeyBinding, passkeyJson, passkeyName, passkeyReply, passkeyResponseShape, passkeyRoute, passkeyUser } from '@/auth/passkey-http';

const input = z.object({ challengeId: z.uuid(), name: passkeyName, response: passkeyResponseShape });
export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const user = await passkeyUser();
    const data = await passkeyJson(request,input);
    const passkey = await finishPasskeyRegistration(user.id,await passkeyBinding(rp),rp,
      { ...data, response: data.response as unknown as RegistrationResponseJSON });
    return passkeyReply({ passkey });
  });
}
