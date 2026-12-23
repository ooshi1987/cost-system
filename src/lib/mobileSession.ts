import { prisma } from '@/lib/prisma';
import type { AuthPayload } from '@/lib/auth';

export interface MobileSession {
  user: { id: string; email: string; role: AuthPayload['role'] };
  store: { id: string; name: string } | null;
  /** 切り替えられる店舗（オーナーは全店舗，スタッフは担当店舗） */
  stores: { id: string; name: string }[];
}

/** iPhoneアプリに返すログイン中の情報 */
export async function mobileSession(auth: AuthPayload): Promise<MobileSession> {
  const stores = auth.role === 'tenant_admin'
    ? await prisma.store.findMany({ where: { tenantId: auth.tenantId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } })
    : (await prisma.storeUser.findMany({ where: { userId: auth.userId }, select: { store: { select: { id: true, name: true } } } })).map((entry) => entry.store);
  return {
    user: { id: auth.userId, email: auth.email, role: auth.role },
    store: stores.find((store) => store.id === auth.storeId) ?? null,
    stores,
  };
}
