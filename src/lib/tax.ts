// 消費税の扱い（画面・API共通）。DB・環境変数にはアクセスしない。
//
// 方針（2026-12-18 決定）: 原価・原価率は「税抜」でそろえる。
// - 食材の単価（Ingredient.costPerUnit）は税抜の 円/登録単位 で持つ。
//   仕入伝票の税込明細は、明細ごとの税率（食品 8% / 酒類など 10%）で割り戻してから単価にする。
// - メニューの販売価格（MenuItem.sellingPrice）はメニュー表どおり「税込」で入力・保存し、
//   原価率・利益の計算時に店内飲食の税率（10%）で税抜に直す。
// - 経費・仕入合計・売上はお金の出入りなので税込のまま（原価率の計算には使わない）。

import type { ReceiptTaxBasis } from './deliveryAmounts';

export type TaxRate = 8 | 10;

/** 仕入明細の税率の初期値（食品の軽減税率）。酒類・資材などは 10% に切り替える。 */
export const DEFAULT_PURCHASE_TAX_RATE: TaxRate = 8;

/** 販売価格（税込）に含まれる税率。店内飲食は 10%。 */
export const SALES_TAX_RATE: TaxRate = 10;

export function isTaxRate(value: unknown): value is TaxRate {
  return value === 8 || value === 10;
}

/** 金額に税が含まれていれば税率で割り戻す（税抜金額）。含まれていなければそのまま。 */
export function excludeTax(amount: number, includesTax: boolean, rate: TaxRate): number {
  return includesTax ? (amount * 100) / (100 + rate) : amount;
}

/** 販売価格（税込）を税抜に直す。 */
export function netSellingPrice(sellingPriceInclTax: number): number {
  return excludeTax(sellingPriceInclTax, true, SALES_TAX_RATE);
}

/**
 * 明細の金額が税込かどうか。伝票の税区分から決まる。
 * 税抜・税込混在の伝票は明細ごとの指定（lineIncludesTax）を使い、指定がなければ null（判定できない）。
 */
export function resolveLineIncludesTax(basis: ReceiptTaxBasis | null | undefined, lineIncludesTax?: unknown): boolean | null {
  if (basis === 'exclusive') return false;
  if (basis === 'inclusive') return true;
  if (basis === 'mixed') return typeof lineIncludesTax === 'boolean' ? lineIncludesTax : null;
  return null;
}

/**
 * 仕入明細1行から税抜の単価（円/単位）を出す。
 * 税込かどうかが分からない明細は null（税込のまま単価にしない）。
 */
export function netUnitCost(line: {
  totalPrice: number;
  quantity: number;
  taxRate?: number | null;
  priceIncludesTax: boolean | null;
}): number | null {
  if (line.priceIncludesTax === null || !(line.quantity > 0)) return null;
  const rate = isTaxRate(line.taxRate) ? line.taxRate : DEFAULT_PURCHASE_TAX_RATE;
  return excludeTax(line.totalPrice, line.priceIncludesTax, rate) / line.quantity;
}
