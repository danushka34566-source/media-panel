import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { verifyRunJwt } from '../src/processing/github/oidc.ts';
test('workflow token verification accepts the trusted issuer/key and rejects invalid signature, issuer, audience and time', async () => {
  const pair = await generateKeyPair('RS256'), other = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(pair.publicKey);
  const keys = createLocalJWKSet({ keys: [{ ...publicJwk, alg: 'RS256', kid: 'fixture' }] });
  const audience = 'https://panel.example.test/api/workers/claim?reservation=fixture';
  const signed = (key = pair.privateKey, issuer = 'https://token.actions.githubusercontent.com', aud = audience, expiry = '2m') =>
    new SignJWT({ repository_id: '11' }).setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .setIssuedAt().setIssuer(issuer).setAudience(aud).setExpirationTime(expiry).sign(key);
  assert.equal((await verifyRunJwt(await signed(), audience, keys)).payload.repository_id, '11');
  await assert.rejects(verifyRunJwt(await signed(other.privateKey), audience, keys));
  await assert.rejects(verifyRunJwt(await signed(pair.privateKey, 'https://untrusted.example.test'), audience, keys));
  await assert.rejects(verifyRunJwt(await signed(pair.privateKey, undefined, 'another-audience'), audience, keys));
  await assert.rejects(verifyRunJwt(await signed(pair.privateKey, undefined, undefined, '-1m'), audience, keys));
});
