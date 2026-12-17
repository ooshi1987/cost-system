import { prisma } from '@/lib/prisma';
import { japanDateKey } from '@/lib/deliveryAmounts';

// 経費の取引先のうち月間金額が多い順に採用する件数（残りは「その他」に集約）
const VENDOR_TOP_N = 3;
const OTHER_KEY = 'その他';
const UNCLASSIFIED_KEY = '未分類';
const SUPPLIES_CATEGORY = '消耗品費';
const SUPPLIES_KEY = '消耗品';
const UTILITY_KEY = '水道光熱費';
// 固定列と同じ名前の取引先が個別列に入ると列が重複するため、個別列の候補から外す（固定列側に集計される）
const RESERVED_KEYS = new Set([SUPPLIES_KEY, UTILITY_KEY, OTHER_KEY]);

export const METHOD_LABELS: Record<string, string> = {
  cash: '現金',
  cashless: 'クレジット',
  transfer: 'オンライン',
  other: 'その他',
};
const METHOD_ORDER = ['cash', 'cashless', 'transfer', 'other'];

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

export interface DailyLedgerRow {
  date: string; // "2026-01-15"
  day: number;
  weekday: string; // "水"
  salesByMethod: Record<string, number>;
  salesTotal: number;
  expenseByVendor: Record<string, number>; // 動的キー（上位N社名）＋ "消耗品"/"水道光熱費"/"その他"
  expenseTotal: number;
  net: number; // salesTotal - expenseTotal
}

export interface DailyLedger {
  year: number;
  month: number;
  vendorColumns: string[]; // 上位N社名（当月分、降順）＋ "消耗品"/"水道光熱費"/"その他"
  methodColumns: string[]; // 実際に使われている入金チャネル
  rows: DailyLedgerRow[];
  monthTotal: Omit<DailyLedgerRow, 'date' | 'day' | 'weekday'>;
}

function emptyTotals(methodColumns: string[], vendorColumns: string[]) {
  return {
    salesByMethod: Object.fromEntries(methodColumns.map((m) => [m, 0])),
    salesTotal: 0,
    expenseByVendor: Object.fromEntries(vendorColumns.map((v) => [v, 0])),
    expenseTotal: 0,
    net: 0,
  };
}

export async function getDailyLedger(storeId: string, year: number, month: number): Promise<DailyLedger> {
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const from = new Date(`${monthKey}-01T00:00:00+09:00`);
  const to = new Date(`${nextMonth}T00:00:00+09:00`);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const [salesTx, expenseTx] = await Promise.all([
    prisma.transaction.findMany({
      where: { storeId, type: 'sale', date: { gte: from, lt: to } },
      select: { date: true, amount: true, method: true },
    }),
    prisma.transaction.findMany({
      where: { storeId, type: 'expense', date: { gte: from, lt: to } },
      select: { date: true, amount: true, vendor: true, category: { select: { name: true } } },
    }),
  ]);

  // 入金チャネル列（当月に使用実績のあるものだけを既定の並び順で表示。無い月は既定4種を表示）
  const usedMethods = new Set(salesTx.map((t) => t.method));
  const orderedUsed = METHOD_ORDER.filter((m) => usedMethods.has(m));
  const unknownUsed = [...usedMethods].filter((m) => !METHOD_ORDER.includes(m));
  const methodColumns = orderedUsed.length > 0 || unknownUsed.length > 0
    ? [...orderedUsed, ...unknownUsed]
    : METHOD_ORDER;

  // 「消耗品費」「水道光熱費」は科目マスタに合わせて固定列にする。
  // 残りの経費（主に仕入）は取引先ごとに集計し、月間金額の上位N社だけを個別列にして残りは「その他」に集約する。
  function vendorKeyOf(t: (typeof expenseTx)[number]): string {
    return t.vendor?.trim() || t.category?.name || UNCLASSIFIED_KEY;
  }
  const vendorTotals = new Map<string, number>();
  for (const t of expenseTx) {
    const catName = t.category?.name;
    if (catName === SUPPLIES_CATEGORY || catName === UTILITY_KEY) continue;
    const key = vendorKeyOf(t);
    vendorTotals.set(key, (vendorTotals.get(key) ?? 0) + t.amount);
  }
  const topVendors = [...vendorTotals.entries()]
    .filter(([name]) => !RESERVED_KEYS.has(name))
    .sort((a, b) => b[1] - a[1])
    .slice(0, VENDOR_TOP_N)
    .map(([name]) => name);
  const vendorColumns = [...topVendors, SUPPLIES_KEY, UTILITY_KEY, OTHER_KEY];

  const rowsMap = new Map<string, DailyLedgerRow>();
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(Date.UTC(year, month - 1, day));
    const key = `${monthKey}-${String(day).padStart(2, '0')}`;
    rowsMap.set(key, {
      date: key,
      day,
      weekday: WEEKDAY_LABELS[d.getUTCDay()],
      ...emptyTotals(methodColumns, vendorColumns),
    });
  }

  for (const t of salesTx) {
    const row = rowsMap.get(japanDateKey(t.date));
    if (!row) continue;
    if (!(t.method in row.salesByMethod)) row.salesByMethod[t.method] = 0;
    row.salesByMethod[t.method] += t.amount;
    row.salesTotal += t.amount;
  }

  for (const t of expenseTx) {
    const row = rowsMap.get(japanDateKey(t.date));
    if (!row) continue;
    const catName = t.category?.name;
    const vendorKey =
      catName === SUPPLIES_CATEGORY ? SUPPLIES_KEY
      : catName === UTILITY_KEY ? UTILITY_KEY
      : topVendors.includes(vendorKeyOf(t)) ? vendorKeyOf(t)
      : OTHER_KEY;
    row.expenseByVendor[vendorKey] += t.amount;
    row.expenseTotal += t.amount;
  }

  const rows = [...rowsMap.values()];
  for (const row of rows) row.net = row.salesTotal - row.expenseTotal;

  const monthTotal = emptyTotals(methodColumns, vendorColumns);
  for (const row of rows) {
    for (const m of methodColumns) monthTotal.salesByMethod[m] += row.salesByMethod[m] ?? 0;
    for (const v of vendorColumns) monthTotal.expenseByVendor[v] += row.expenseByVendor[v] ?? 0;
    monthTotal.salesTotal += row.salesTotal;
    monthTotal.expenseTotal += row.expenseTotal;
  }
  monthTotal.net = monthTotal.salesTotal - monthTotal.expenseTotal;

  return { year, month, vendorColumns, methodColumns, rows, monthTotal };
}
