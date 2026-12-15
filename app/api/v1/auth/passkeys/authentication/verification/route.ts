import { z } from 'zod';
import type { AuthenticationResponseJSON } from 'simplewebauthn-server';
import { auth, signInWithVerifiedPasskey } from '@/auth/server';
import { completeLoginVerificationChallenge, findUserById, findUserByIdentifier } from '@/auth/users';
import { finishPasskeyAuthentication, PasskeyError } from '@/auth/passkeys';
import { passkeyBinding, passkeyJson, passkeyReply, passkeyResponseShape, passkeyRoute } from '@/auth/passkey-http';

const input = z.object({ challengeId: z.uuid(), response: passkeyResponseShape, identifier: z.string().trim().min(1).max(320).optional() });
export function POST(request: Request) {
  return passkeyRoute(request, async rp => {
    const data = await passkeyJson(request,input);
    const identity = await finishPasskeyAuthentication(await passkeyBinding(rp),rp,
      { ...data, response: data.response as unknown as AuthenticationResponseJSON });
    const session = await auth();
    if (data.identifier && (await findUserByIdentifier(data.identifier))?.id !== identity.userId) {
      throw new PasskeyError(409, 'Use a passkey for the account you are verifying, or choose another verification method.');
    }
    if (session?.user?.status === 'active' && session.user.id !== identity.userId) {
      throw new PasskeyError(409, 'This passkey belongs to a different account. Sign out before switching accounts.');
    }
    if (session?.user?.twoFactorPending) {
      const pending = await findUserById(identity.userId);
      const current = await auth();
      if (!pending?.loginVerificationNonce || current?.user?.id !== identity.userId ||
          !current.user.twoFactorPending || !await completeLoginVerificationChallenge(identity.userId,pending.loginVerificationNonce)) {
        throw new PasskeyError(403, 'This sign-in verification expired. Please sign in again.');
      }
    }
    await signInWithVerifiedPasskey(identity.userId,identity.passkeyId);
    return passkeyReply({ nextPath: '/' });
  });
}
