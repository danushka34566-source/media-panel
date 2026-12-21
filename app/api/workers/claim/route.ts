import { exchangeRunIdentity } from '@/processing/github/identity';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    const reservation = new URL(request.url).searchParams.get('reservation') ?? '';
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) throw new Error('Missing workflow identity');
    return Response.json(await exchangeRunIdentity(reservation, token), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Workflow identity was rejected. Check the reserved repository, commit, run and attempt.' }, { status: 401 });
  }
}
