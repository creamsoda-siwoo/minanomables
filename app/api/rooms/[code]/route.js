import { NextResponse } from 'next/server';
import { roomOp } from '@/lib/server/rooms';
import { fail } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// POST /api/rooms/:code  { op: join|leave|addBot|kick|start|rematch|action|tick, token, ... }
export async function POST(req, { params }) {
  try {
    const { code } = await params;
    const body = await req.json();
    const room = await roomOp(code, body.op, body.token, body);
    return NextResponse.json({ ok: true, room });
  } catch (e) {
    return fail(e);
  }
}
