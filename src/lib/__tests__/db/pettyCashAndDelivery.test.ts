import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestStore, loadPrisma, localTestDatabaseUrl } from './helpers';

const run = localTestDatabaseUrl() ? describe : describe.skip;

run('小口現金・仕入伝票→経費連動（ローカルDB）', () => {
  let prisma: PrismaClient;
  let storeId: string;
  let tenantId: string;

  beforeAll(async () => {
    prisma = await loadPrisma();
    ({ store: { id: storeId }, tenant: { id: tenantId } } = await createTestStore(prisma));
  });
  afterAll(async () => {
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  describe('getPettyCashBalance', () => {
    it('取引が無ければ 0 / 実残高記録なし', async () => {
      const { getPettyCashBalance } = await import('@/lib/calculations');
      expect(await getPettyCashBalance(storeId)).toEqual({ bookBalance: 0, lastCountedAt: null });
    });

    it('現金の売上−現金の経費だけを積み上げる（クレジット・その他は混ぜない）', async () => {
      const { getPettyCashBalance } = await import('@/lib/calculations');
      const mk = (type: string, amount: number, method: string) =>
        prisma.transaction.create({ data: { storeId, type, amount, method, date: new Date() } });
      await mk('sale', 10000, 'cash');
      await mk('sale', 5000, 'cashless');
      await mk('expense', 3000, 'cash');
      await mk('expense', 7000, 'other'); // 仕入伝票由来など
      expect((await getPettyCashBalance(storeId)).bookBalance).toBe(7000);
    });

    it('実残高記録以降の現金取引だけを足す', async () => {
      const { getPettyCashBalance } = await import('@/lib/calculations');
      const countedAt = new Date(Date.now() + 1000);
      await prisma.cashCount.create({ data: { storeId, countedAt, bookBalance: 7000, actualBalance: 6500, difference: -500 } });
      await prisma.transaction.create({ data: { storeId, type: 'sale', amount: 1000, method: 'cash', date: new Date(), createdAt: new Date(Date.now() + 5000) } });
      const r = await getPettyCashBalance(storeId);
      expect(r.bookBalance).toBe(7500);
      expect(r.lastCountedAt?.getTime()).toBe(countedAt.getTime());
    });

    it('小数の金額でも帳簿残高に浮動小数点の端数が出ない（0.1+0.2）', async () => {
      const { getPettyCashBalance } = await import('@/lib/calculations');
      const { store, tenant } = await createTestStore(prisma);
      try {
        for (const amount of [0.1, 0.2]) await prisma.transaction.create({ data: { storeId: store.id, type: 'sale', amount, method: 'cash', date: new Date() } });
        expect((await getPettyCashBalance(store.id)).bookBalance).toBe(0.3);
      } finally {
        await prisma.tenant.delete({ where: { id: tenant.id } });
      }
    });
  });

  describe('syncDeliveryExpense（伝票→経費1件）', () => {
    const makeSlip = async (ocrRawData: string | null, prices: number[], vendor: string | null = '山田商店') => {
      const ing = await prisma.ingredient.create({ data: { storeId, name: `食材${Math.random()}`, unit: 'kg', costPerUnit: 1 } });
      return prisma.deliverySlip.create({ data: {
        storeId, vendor, ocrRawData, createdAt: new Date('2027-01-20T09:00:00+09:00'),
        deliveryItems: { create: prices.map((p) => ({ ingredientId: ing.id, quantity: 1, unit: 'kg', totalPrice: p })) },
      } });
    };
    const sync = async (slipId: string) => {
      const { syncDeliveryExpense } = await import('@/lib/deliveryExpense');
      await prisma.$transaction((tx) => syncDeliveryExpense(tx, storeId, slipId));
    };

    it('原本の日付・税込合計で経費を作り、再実行しても1件のまま', async () => {
      const raw = JSON.stringify({ version: 2, items: [], receipt: { statedTotal: 1650, externalTax: 150, taxBasis: 'exclusive', documentDate: '2027-01-05' } });
      const slip = await makeSlip(raw, [1000, 500]);
      await sync(slip.id); await sync(slip.id);
      const rows = await prisma.transaction.findMany({ where: { id: `dx1_${slip.id}` } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: 'expense', amount: 1650, vendor: '山田商店', method: 'other', source: 'delivery_slip_v1' });
      expect(rows[0].date.toISOString()).toBe('2027-01-05T03:00:00.000Z'); // 日本時間の正午
    });

    it('旧形式（税情報なし）は明細合計・登録日（日本時間）で作る', async () => {
      const slip = await makeSlip('[]', [300, 200]);
      await sync(slip.id);
      const row = await prisma.transaction.findUniqueOrThrow({ where: { id: `dx1_${slip.id}` } });
      expect(row.amount).toBe(500);
      expect(row.date.toISOString()).toBe('2027-01-20T03:00:00.000Z');
    });

    it('明細を修正して再同期すると経費の金額も追従する', async () => {
      const slip = await makeSlip(null, [800]);
      await sync(slip.id);
      await prisma.deliveryItem.updateMany({ where: { deliverySlipId: slip.id }, data: { totalPrice: 900 } });
      await sync(slip.id);
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: `dx1_${slip.id}` } })).amount).toBe(900);
    });

    it('他店舗の伝票IDでは何も作らない', async () => {
      const slip = await makeSlip(null, [100]);
      const { store: other, tenant } = await createTestStore(prisma);
      try {
        const { syncDeliveryExpense } = await import('@/lib/deliveryExpense');
        await prisma.$transaction((tx) => syncDeliveryExpense(tx, other.id, slip.id));
        expect(await prisma.transaction.count({ where: { id: `dx1_${slip.id}` } })).toBe(0);
      } finally {
        await prisma.tenant.delete({ where: { id: tenant.id } });
      }
    });
  });
});
