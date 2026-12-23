import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth, signToken } from '@/lib/auth';
import { mobileSession } from '@/lib/mobileSession';

/** iPhoneアプリの店舗切替（POST /api/mobile/session）。新しいトークンを本文で返す */
export async function POST(request: NextRequest) {
  const auth = await getAuth(request);
  if (!auth || auth.tenantId === '__super__') return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });

  let storeId: unknown;
  try { ({ storeId } = await request.json()); } catch { return NextResponse.json({ error: '入力内容を確認してください' }, { status: 400 }); }
  if (typeof storeId !== 'string') return NextResponse.json({ error: '無効な店舗です' }, { status: 400 });

  const allowed = auth.role === 'tenant_admin'
    ? await prisma.store.findFirst({ where: { id: storeId, tenantId: auth.tenantId }, select: { id: true } })
    : await prisma.storeUser.findFirst({ where: { userId: auth.userId, storeId }, select: { storeId: true } });
  if (!allowed) return NextResponse.json({ error: '無効な店舗です' }, { status: 400 });

  const payload = { ...auth, storeId };
  const token = await signToken(payload);
  return NextResponse.json({ token, ...(await mobileSession(payload)) });
}

/** ログイン中の情報（アプリ起動時の確認用） */
export async function GET(request: NextRequest) {
  const auth = await getAuth(request);
  if (!auth || auth.tenantId === '__super__') return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
  return NextResponse.json(await mobileSession(auth));
}
