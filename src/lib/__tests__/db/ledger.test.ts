import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestStore, loadPrisma, localTestDatabaseUrl } from './helpers';

const run = localTestDatabaseUrl() ? describe : describe.skip;

run('日次集計表 getDailyLedger（ローカルDB）', () => {
  let prisma: PrismaClient;
  let storeId: string;
  let tenantId: string;
  let getDailyLedger: typeof import('@/lib/dailyLedger').getDailyLedger;

  beforeAll(async () => {
    prisma = await loadPrisma();
    ({ getDailyLedger } = await import('@/lib/dailyLedger'));
    ({ store: { id: storeId }, tenant: { id: tenantId } } = await createTestStore(prisma));
  });
  afterAll(async () => {
    await prisma.tenant.delete({ where: { id: tenantId } }); // Cascade
    await prisma.$disconnect();
  });

  const sale = (date: string, amount: number, method = 'cash') =>
    prisma.transaction.create({ data: { storeId, type: 'sale', date: new Date(date), amount, method } });
  const categoryIds = new Map<string, string>();
  const expense = async (date: string, amount: number, vendor: string | null, categoryName?: string) => {
    let categoryId: string | null = null;
    if (categoryName) {
      if (!categoryIds.has(categoryName)) categoryIds.set(categoryName, (await prisma.category.create({ data: { storeId, name: categoryName, kind: 'expense' } })).id);
      categoryId = categoryIds.get(categoryName)!;
    }
    return prisma.transaction.create({ data: { storeId, type: 'expense', date: new Date(date), amount, vendor, method: 'other', categoryId } });
  };

  it('空の月: 日数ぶんの行（2028年2月=29日）と既定の入金4種、合計0', async () => {
    const l = await getDailyLedger(storeId, 2028, 2);
    expect(l.rows).toHaveLength(29);
    expect(l.methodColumns).toEqual(['cash', 'cashless', 'transfer', 'other']);
    expect(l.monthTotal.salesTotal).toBe(0);
    expect(l.rows[0].weekday).toBe('火'); // 2028-02-01
  });

  it('日本時間の暦日で振り分ける（JST 23:59 は当日、翌日0:00 は翌日、月末0:00は翌月）', async () => {
    await sale('2027-01-05T23:59:00+09:00', 1000);
    await sale('2027-01-06T00:00:00+09:00', 2000);
    await sale('2026-12-31T23:59:59+09:00', 9999); // 前月: 1月に含めない
    await sale('2027-02-01T00:00:00+09:00', 8888); // 翌月: 1月に含めない
    const l = await getDailyLedger(storeId, 2027, 1);
    expect(l.rows[4].salesTotal).toBe(1000);
    expect(l.rows[5].salesTotal).toBe(2000);
    expect(l.monthTotal.salesTotal).toBe(3000);
  });

  it('入金方法別・不明な方法も列に出て、行合計＝方法別の合計', async () => {
    await sale('2027-03-10T12:00:00+09:00', 500, 'cash');
    await sale('2027-03-10T12:00:00+09:00', 300, 'cashless');
    await sale('2027-03-10T12:00:00+09:00', 200, 'paypay');
    const l = await getDailyLedger(storeId, 2027, 3);
    const row = l.rows[9];
    expect(row.salesTotal).toBe(1000);
    expect(l.methodColumns).toEqual(['cash', 'cashless', 'paypay']);
    expect(Object.values(row.salesByMethod).reduce((a, b) => a + b, 0)).toBe(row.salesTotal);
  });

  it('経費: 上位3社＋消耗品＋水道光熱費＋その他に集約し、総額は欠落も二重もしない', async () => {
    const d = '2027-04-15T12:00:00+09:00';
    await expense(d, 5000, 'A商店');
    await expense(d, 4000, 'B酒店');
    await expense(d, 3000, 'C青果');
    await expense(d, 1000, 'D精肉');
    await expense(d, 500, 'E乾物');
    await expense(d, 700, null, '消耗品費');
    await expense(d, 900, null, '水道光熱費');
    await expense(d, 100, null); // 取引先も科目もない → 未分類（上位に入らなければその他）
    const l = await getDailyLedger(storeId, 2027, 4);
    expect(l.vendorColumns).toEqual(['A商店', 'B酒店', 'C青果', '消耗品', '水道光熱費', 'その他']);
    const row = l.rows[14];
    expect(row.expenseByVendor).toMatchObject({ A商店: 5000, B酒店: 4000, C青果: 3000, 消耗品: 700, 水道光熱費: 900, その他: 1600 });
    expect(Object.values(row.expenseByVendor).reduce((a, b) => a + b, 0)).toBe(row.expenseTotal);
    expect(row.expenseTotal).toBe(15200);
    expect(l.monthTotal.expenseTotal).toBe(15200);
    expect(row.net).toBe(-15200);
  });

  it('月合計 = 各日の合計の総和（売上・経費・差引）', async () => {
    await sale('2027-05-01T12:00:00+09:00', 10000);
    await sale('2027-05-31T12:00:00+09:00', 20000);
    await expense('2027-05-02T12:00:00+09:00', 4000, 'A商店');
    const l = await getDailyLedger(storeId, 2027, 5);
    expect(l.monthTotal.salesTotal).toBe(l.rows.reduce((s, r) => s + r.salesTotal, 0));
    expect(l.monthTotal.expenseTotal).toBe(l.rows.reduce((s, r) => s + r.expenseTotal, 0));
    expect(l.monthTotal.net).toBe(26000);
  });

  it('取引先名が列名と同じ「その他」でも列が重複しない', async () => {
    const d = '2027-06-10T12:00:00+09:00';
    await expense(d, 9000, 'その他');
    await expense(d, 100, 'F商店');
    const l = await getDailyLedger(storeId, 2027, 6);
    expect(new Set(l.vendorColumns).size).toBe(l.vendorColumns.length);
    expect(l.monthTotal.expenseTotal).toBe(9100);
  });
});
