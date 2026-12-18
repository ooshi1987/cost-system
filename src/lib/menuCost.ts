// メニュー原価・原価率の計算（画面・API共通）。DB・環境変数にはアクセスしない。
//
// 食材の単価は 円/登録単位。仕入伝票の単位がそのまま登録単位になる（単位が違う伝票は保存時に拒否）。
// レシピ明細は分量の単位（unit）を持てる。unit が空なら「食材の登録単位」で入れた分量として扱う（従来の明細）。
// unit が登録単位と違えば、計算時に登録単位へ換算する（例: 1,000円/kg の食材を 150g → 150円）。
// 換算できない明細（g と 個 など）は原価を出さない（null）。
//
// 税: 食材単価は税抜。販売価格は税込で保存し、原価率・利益は税抜の販売価格で計算する（src/lib/tax.ts）。

import { convertQuantity } from './units';
import { netSellingPrice } from './tax';

export interface CostLine {
  quantity: number;
  /** レシピ明細の分量の単位。null/未指定なら食材の登録単位 */
  unit?: string | null;
  ingredient: { costPerUnit: number; unit?: string; priceSource?: string };
}

/** 分量を食材の登録単位に直した値。換算できなければ null。 */
export function quantityInIngredientUnit(line: CostLine): number | null {
  if (!line.unit || !line.ingredient.unit) return line.quantity;
  return convertQuantity(line.quantity, line.unit, line.ingredient.unit);
}

/** 明細1行の材料費（円）。換算できなければ null。 */
export function lineCost(line: CostLine): number | null {
  const qty = quantityInIngredientUnit(line);
  return qty === null ? null : line.ingredient.costPerUnit * qty;
}

/** 単位を換算できない明細の数（食材の単位を後から変えた場合など） */
export function unconvertibleCount(lines: readonly CostLine[]): number {
  return lines.filter((line) => quantityInIngredientUnit(line) === null).length;
}

/** 小数第1位に丸める（原価率・利益の表示用） */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 材料費の合計（円）。空のレシピは 0。換算できない明細が1つでもあれば null（過小な原価を出さない）。 */
export function recipeCost(lines: readonly CostLine[]): number | null {
  let sum = 0;
  for (const line of lines) {
    const cost = lineCost(line);
    if (cost === null) return null;
    sum += cost;
  }
  return sum;
}

/**
 * 原価率（%）＝ 税抜原価 ÷ 税抜販売価格。sellingPrice は税込の販売価格を渡す（内部で税抜に直す）。
 * 販売価格が 0 以下・非数のときは null（0除算で Infinity/NaN を出さない）。
 * 丸めはしない。表示側で round1 を使う。
 */
export function costRatePercent(cost: number | null, sellingPrice: number): number | null {
  if (cost === null || !Number.isFinite(cost) || !Number.isFinite(sellingPrice) || sellingPrice <= 0) return null;
  return (cost / netSellingPrice(sellingPrice)) * 100;
}

/** 1皿の利益（円）＝ 税抜販売価格 − 税抜原価。sellingPrice は税込。 */
export function profitPerDish(cost: number, sellingPrice: number): number {
  return netSellingPrice(sellingPrice) - cost;
}

/** 単価が未設定（0円・未連動）の食材の数。原価が実際より低く見える原因になる。 */
export function unpricedCount(lines: readonly CostLine[]): number {
  return lines.filter((line) => line.ingredient.priceSource === 'unset' || !(line.ingredient.costPerUnit > 0)).length;
}

export interface MenuLike {
  name: string;
  sellingPrice: number;
  recipeItems: readonly CostLine[];
}

/** 原価率を計算できるメニュー（販売価格が正で、レシピが1件以上、全明細の単位を換算できる）か */
export function hasComputableCost(menu: MenuLike): boolean {
  return menu.sellingPrice > 0 && menu.recipeItems.length > 0 && unconvertibleCount(menu.recipeItems) === 0;
}

/** メニュー別の原価・利益・原価率（レポート用。小数第1位に丸める。原価・利益は税抜） */
export function menuProfit(menu: MenuLike) {
  const cost = recipeCost(menu.recipeItems);
  if (cost === null) return { costPrice: null, profit: null, costRate: null };
  const rate = costRatePercent(cost, menu.sellingPrice);
  return {
    costPrice: round1(cost),
    profit: round1(profitPerDish(cost, menu.sellingPrice)),
    costRate: rate === null ? null : round1(rate),
  };
}

/** 全メニューの平均原価率（%、整数に丸め）。対象メニューが無ければ null。 */
export function averageCostRate(menus: readonly MenuLike[]): number | null {
  const rates = menus
    .filter(hasComputableCost)
    .map((menu) => menuProfit(menu).costRate)
    .filter((rate): rate is number => rate !== null);
  if (rates.length === 0) return null;
  return Math.round(rates.reduce((acc, rate) => acc + rate, 0) / rates.length);
}
