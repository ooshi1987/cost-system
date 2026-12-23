import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { signToken } from '@/lib/auth';
import { mobileSession } from '@/lib/mobileSession';

/**
 * iPhoneアプリ用ログイン。Cookie ではなく本文でトークンを返す（アプリは Keychain に保存し，Bearer で送る）。
 * 運営者（SuperAdmin）はアプリでは使えない。
 */
export async function POST(request: NextRequest) {
  try {
    let body: { email?: unknown; password?: unknown };
    try { body = await request.json(); } catch { return NextResponse.json({ error: '入力内容を確認してください' }, { status: 400 }); }
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      return NextResponse.json({ error: 'メールアドレスとパスワードを入力してください' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { storeUsers: true },
    });
    const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !ok) return NextResponse.json({ error: 'メールアドレスまたはパスワードが違います' }, { status: 401 });

    let storeId: string | null = null;
    if (user.role === 'tenant_admin') {
      const firstStore = await prisma.store.findFirst({ where: { tenantId: user.tenantId }, orderBy: { createdAt: 'asc' } });
      storeId = firstStore?.id ?? null;
    } else {
      storeId = user.storeUsers[0]?.storeId ?? null;
    }
    if (!storeId) return NextResponse.json({ error: '使える店舗がありません。管理者に確認してください' }, { status: 403 });

    const payload = {
      userId: user.id,
      tenantId: user.tenantId,
      storeId,
      role: user.role as 'tenant_admin' | 'store_staff',
      email: user.email,
    };
    const token = await signToken(payload);
    return NextResponse.json({ token, ...(await mobileSession(payload)) });
  } catch (error) {
    console.error('mobile login error', error);
    return NextResponse.json({ error: 'ログインできませんでした' }, { status: 500 });
  }
}
