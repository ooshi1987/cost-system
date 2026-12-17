// メニュー原価・原価率の計算（画面・API共通）。DB・環境変数にはアクセスしない。
//
// 前提: レシピの分量は「食材に登録された単位」と同じ単位で入力する（g↔kg などの換算は行わない）。
// 食材の単価は 円/登録単位。仕入伝票の単位がそのまま登録単位になる（単位が違う伝票は保存時に拒否）。

export interface CostLine {
  quantity: number;
  ingredient: { costPerUnit: number; priceSource?: string };
}

/** 小数第1位に丸める（原価率・利益の表示用） */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 材料費の合計（円）。空のレシピは 0。 */
export function recipeCost(lines: readonly CostLine[]): number {
  return lines.reduce((sum, line) => sum + line.ingredient.costPerUnit * line.quantity, 0);
}

/**
 * 原価率（%）。販売価格が 0 以下・非数のときは null（0除算で Infinity/NaN を出さない）。
 * 丸めはしない。表示側で round1 を使う。
 */
export function costRatePercent(cost: number, sellingPrice: number): number | null {
  if (!Number.isFinite(cost) || !Number.isFinite(sellingPrice) || sellingPrice <= 0) return null;
  return (cost / sellingPrice) * 100;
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

/** 原価率を計算できるメニュー（販売価格が正で、レシピが1件以上）か */
export function hasComputableCost(menu: MenuLike): boolean {
  return menu.sellingPrice > 0 && menu.recipeItems.length > 0;
}

/** メニュー別の原価・利益・原価率（レポート用。小数第1位に丸める） */
export function menuProfit(menu: MenuLike) {
  const cost = recipeCost(menu.recipeItems);
  const rate = costRatePercent(cost, menu.sellingPrice);
  return {
    costPrice: round1(cost),
    profit: round1(menu.sellingPrice - cost),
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
