import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyToken } from '@/lib/auth';
import { bearerToken } from '@/lib/bearer';

const PUBLIC_PATHS = [
  '/login',
  '/signup',
  '/help',
  '/privacy',
  '/design',
  '/forgot-password',
  '/reset-password',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/mobile/login',
  '/_next',
  '/icon',
  '/apple-icon',
  '/manifest.webmanifest',
  '/sw.js',
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // LP・デモページは認証不要
  if (pathname === '/' || pathname === '/demo') {
    return NextResponse.next();
  }

  // 公開パスはスルー
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const cookieToken = request.cookies.get('auth-token')?.value;
  const appToken = cookieToken ? undefined : bearerToken(request.headers.get('authorization'));
  const token = cookieToken ?? appToken;
  // iPhoneアプリ（Bearer）からのAPI呼び出しは，ログイン画面へ飛ばさず401を返す
  const isAppApi = pathname.startsWith('/api') && request.headers.has('authorization') && !cookieToken;
  if (!token) {
    if (isAppApi) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const auth = await verifyToken(token);
  if (!auth && appToken) {
    return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
  }
  if (!auth) {
    const res = NextResponse.redirect(new URL('/login', request.url));
    res.cookies.delete('auth-token');
    return res;
  }

  // SuperAdmin は /super-admin のみアクセス可（他ページはホームへ）
  if (auth.tenantId === '__super__' && !pathname.startsWith('/super-admin') && !pathname.startsWith('/api')) {
    return NextResponse.redirect(new URL('/super-admin', request.url));
  }

  // storeId が確定していない store_staff はエラー
  if (auth.role === 'store_staff' && !auth.storeId) {
    if (appToken) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
    const res = NextResponse.redirect(new URL('/login', request.url));
    res.cookies.delete('auth-token');
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
