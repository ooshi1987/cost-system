import { prisma } from './prisma';

export interface PettyCashBalance {
  bookBalance: number;
  lastCountedAt: Date | null;
}

/**
 * 小口現金の帳簿上の残高を計算する。
 * 直近の実残高記録（CashCount）を基準に、それ以降の現金取引（売上-経費）を積み上げる。
 * 記録が無ければ基準残高0から全期間の現金取引で計算する。
 */
export async function getPettyCashBalance(storeId: string): Promise<PettyCashBalance> {
  const lastCount = await prisma.cashCount.findFirst({
    where: { storeId },
    orderBy: { countedAt: 'desc' },
  });

  const baseBalance = lastCount?.actualBalance ?? 0;
  const since = lastCount?.countedAt;

  const cashTransactions = await prisma.transaction.findMany({
    where: {
      storeId,
      method: 'cash',
      ...(since ? { createdAt: { gt: since } } : {}),
    },
    select: { type: true, amount: true },
  });

  // 小数の金額（0.1+0.2 など）で浮動小数点の端数が残らないよう、銭（1/100円）の整数で集計する。
  const netCents = cashTransactions.reduce(
    (sum, t) => sum + Math.round(t.amount * 100) * (t.type === 'sale' ? 1 : -1),
    0
  );

  return {
    bookBalance: (Math.round(baseBalance * 100) + netCents) / 100,
    lastCountedAt: lastCount?.countedAt ?? null,
  };
}
