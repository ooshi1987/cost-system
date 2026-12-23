import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from '@/lib/auth';
import { getDailyLedger } from '@/lib/dailyLedger';
import { japanDateKey } from '@/lib/deliveryAmounts';

export const dynamic = 'force-dynamic';

/** iPhoneアプリの日報（?year=2026&month=1） */
export async function GET(request: NextRequest) {
  const auth = await getAuth(request);
  if (!auth?.storeId) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });

  const today = japanDateKey();
  const yearParam = Number(request.nextUrl.searchParams.get('year'));
  const monthParam = Number(request.nextUrl.searchParams.get('month'));
  const year = Number.isInteger(yearParam) && yearParam > 2000 && yearParam < 2100 ? yearParam : Number(today.slice(0, 4));
  const month = Number.isInteger(monthParam) && monthParam >= 1 && monthParam <= 12 ? monthParam : Number(today.slice(5, 7));
  try {
    return NextResponse.json(await getDailyLedger(auth.storeId, year, month));
  } catch (error) {
    console.error('mobile daily ledger error', error);
    return NextResponse.json({ error: '日報を読み込めませんでした' }, { status: 500 });
  }
}
