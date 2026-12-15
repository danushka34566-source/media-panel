import { z } from 'zod';
import type { RegistrationResponseJSON } from 'simplewebauthn-server';
import { finishPasskeyRegistration } from '@/auth/passkeys';
import { passkeyBinding, passkeyJson, passkeyName, passkeyReply, passkeyResponseShape, passkeyRoute, passkeyUser } from '@/auth/passkey-http';
import { withProfileGrant } from '@/auth/profile-security';

const input = z.object({ challengeId: z.uuid(), name: passkeyName, response: passkeyResponseShape });
export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const user = await passkeyUser();
    const data = await passkeyJson(request,input);
    const binding=await passkeyBinding(rp);
    const passkey = await withProfileGrant(user,binding,rp,'passkeys',request.headers.get('x-profile-proof') ?? '',client=>
      finishPasskeyRegistration(user.id,binding,rp,{...data,response:data.response as unknown as RegistrationResponseJSON},client));
    return passkeyReply({ passkey });
  });
}
