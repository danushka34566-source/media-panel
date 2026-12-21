import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const githubKeys = createRemoteJWKSet(new URL('https://token.actions.githubusercontent.com/.well-known/jwks'));
export const verifyRunJwt = (token: string, audience: string, keys: JWTVerifyGetKey = githubKeys) =>
  jwtVerify(token, keys, { issuer: 'https://token.actions.githubusercontent.com', audience,
    algorithms: ['RS256'], maxTokenAge: '10m' });
