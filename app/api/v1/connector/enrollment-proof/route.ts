import { ACCESS_STATE_PATTERN, getAccessBootstrapConfig } from '@/access/config';
import { readOriginProof } from '@/access/enrollment';

export async function GET(request: Request) {
  const nonce = request.headers.get('x-enrollment-proof');
  if (!getAccessBootstrapConfig() || !nonce || !ACCESS_STATE_PATTERN.test(nonce)) {
    return new Response(null, { status: 404 });
  }
  const proof = await readOriginProof(nonce);
  if (!proof) return new Response(null, { status: 404 });
  return new Response(proof, { headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' } });
}
