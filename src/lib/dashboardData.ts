import { prisma } from '@/lib/prisma';
import { calculateReceiptAmounts, getDeliveryDocumentDate, getDeliveryPurchaseTotal, getJapanMonthWindows, japanDateKey, readReceiptMetadata } from '@/lib/deliveryAmounts';
import { DELIVERY_EXPENSE_SOURCE } from '@/lib/deliveryExpense';

export interface DashboardDailyRecord {
  date: string;
  salesTotal: number;
  hasSales: boolean;
  needsReview: boolean;
}

export interface DashboardData {
  storeName: string | null;
  dateLabel: string;
  todayHasSales: boolean;
  todaySlipCount: number;
  monthlySales: number;
  monthlyExpense: number;
  monthlyPurchase: number;
  reviewCount: number;
  receiptDifferences: number;
  dailyRecords: DashboardDailyRecord[];
}

/** ホーム画面の数字（Webのダッシュボードと iPhoneアプリで共通） */
export async function getDashboardData(storeId: string, now: Date = new Date()): Promise<DashboardData> {
  const todayKey = japanDateKey(now);
  const monthWindows = getJapanMonthWindows(now, 2);
  const monthKey = todayKey.slice(0, 7);
  const [transactions, deliverySlips, store] = await Promise.all([
    prisma.transaction.findMany({
      where: { storeId, date: { gte: monthWindows[0].start } },
      select: { id: true, type: true, date: true, amount: true, needsReview: true, source: true },
    }),
    prisma.deliverySlip.findMany({
      where: { storeId },
      select: { createdAt: true, ocrRawData: true, deliveryItems: { select: { totalPrice: true } } },
    }),
    prisma.store.findUnique({ where: { id: storeId }, select: { name: true } }),
  ]);

  const slips = deliverySlips.map((slip) => ({
    ...slip,
    documentDate: getDeliveryDocumentDate(slip),
    total: getDeliveryPurchaseTotal(slip),
  }));
  const monthTransactions = transactions.filter((transaction) => japanDateKey(transaction.date).slice(0, 7) === monthKey);
  const reviewCount = new Set(monthTransactions.filter((transaction) => transaction.needsReview).map((transaction) =>
    transaction.source === 'sales_closing_v1' ? transaction.id.match(/^(sc1_[0-9a-f]{64}_)/)?.[1] ?? transaction.id : transaction.id,
  )).size;
  const monthlySales = monthTransactions.filter((transaction) => transaction.type === 'sale').reduce((sum, transaction) => sum + transaction.amount, 0);
  // 仕入は伝票側で数えるため、伝票から自動作成した経費取引は除く（二重計上防止）
  const monthlyExpense = monthTransactions.filter((transaction) => transaction.type === 'expense' && transaction.source !== DELIVERY_EXPENSE_SOURCE).reduce((sum, transaction) => sum + transaction.amount, 0);
  const monthSlips = slips.filter((slip) => slip.documentDate.slice(0, 7) === monthKey);
  const monthlyPurchase = monthSlips.reduce((sum, slip) => sum + slip.total, 0);
  const receiptDifferences = monthSlips.filter((slip) => {
    const receipt = readReceiptMetadata(slip.ocrRawData);
    return receipt && calculateReceiptAmounts(slip.deliveryItems, receipt.statedTotal, receipt.externalTax).difference !== 0;
  }).length;

  const dailyRecords: DashboardDailyRecord[] = Array.from({ length: 7 }, (_, index) => {
    const key = japanDateKey(new Date(now.getTime() - index * 24 * 60 * 60 * 1000));
    const sales = transactions.filter((transaction) => transaction.type === 'sale' && japanDateKey(transaction.date) === key);
    return {
      date: key,
      salesTotal: sales.reduce((sum, transaction) => sum + transaction.amount, 0),
      hasSales: sales.length > 0,
      needsReview: sales.some((transaction) => transaction.needsReview),
    };
  });
  const dateLabel = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric', weekday: 'long' }).format(now);

  return {
    storeName: store?.name ?? null,
    dateLabel,
    todayHasSales: dailyRecords[0].hasSales,
    todaySlipCount: slips.filter((slip) => slip.documentDate === todayKey).length,
    monthlySales,
    monthlyExpense,
    monthlyPurchase,
    reviewCount,
    receiptDifferences,
    dailyRecords,
  };
}
