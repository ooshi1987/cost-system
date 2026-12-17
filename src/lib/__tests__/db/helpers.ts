import type { PrismaClient } from '@prisma/client';

// 本番DBに絶対つながないための安全弁: ローカルのDBだけを許可する。
export function localTestDatabaseUrl(): string | null {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) return null;
  try {
    const host = new URL(value).hostname;
    return host === 'localhost' || host === '127.0.0.1' ? value : null;
  } catch {
    return null;
  }
}

export async function loadPrisma(): Promise<PrismaClient> {
  const url = localTestDatabaseUrl();
  if (!url) throw new Error('TEST_DATABASE_URL（localhost のみ）が必要です');
  process.env.DATABASE_URL = url;
  return (await import('@/lib/prisma')).prisma;
}

let seq = 0;
export async function createTestStore(prisma: PrismaClient) {
  const n = `${Date.now()}_${seq++}`;
  const tenant = await prisma.tenant.create({ data: { name: `テスト会社${n}`, email: `t${n}@example.test` } });
  const store = await prisma.store.create({ data: { tenantId: tenant.id, name: `テスト店舗${n}` } });
  return { tenant, store };
}
