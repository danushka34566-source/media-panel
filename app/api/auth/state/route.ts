import { NextResponse } from 'next/server';
import { getAuthAction } from '@/auth/actions';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    return NextResponse.json(await getAuthAction(), { headers });
  } catch {
    return NextResponse.json({ error: 'Could not load session' }, { status: 503, headers });
  }
}
