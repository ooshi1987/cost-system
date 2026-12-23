import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from '@/lib/auth';
import { getDashboardData } from '@/lib/dashboardData';

export const dynamic = 'force-dynamic';

/** iPhoneアプリのホーム画面 */
export async function GET(request: NextRequest) {
  const auth = await getAuth(request);
  if (!auth?.storeId) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
  try {
    return NextResponse.json(await getDashboardData(auth.storeId));
  } catch (error) {
    console.error('mobile dashboard error', error);
    return NextResponse.json({ error: 'ホームを読み込めませんでした' }, { status: 500 });
  }
}
