import { NextResponse } from 'next/server';
import { HttpError } from './rooms.js';

export function fail(e) {
  const known = e instanceof HttpError;
  if (!known) console.error(e);
  return NextResponse.json({ ok: false, error: known ? e.message : '서버 오류가 발생했습니다.' }, { status: known ? e.status : 500 });
}
