import { NextResponse } from 'next/server';
import { createRoom } from '@/lib/server/rooms';
import { fail } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    const { token, name, char, settings } = await req.json();
    const room = await createRoom(token, name, { char, settings });
    return NextResponse.json({ ok: true, room });
  } catch (e) {
    return fail(e);
  }
}
