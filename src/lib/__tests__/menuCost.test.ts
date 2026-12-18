import { describe, expect, it } from 'vitest';
import { averageCostRate, costRatePercent, hasComputableCost, lineCost, menuProfit, recipeCost, round1, unconvertibleCount, unpricedCount } from '../menuCost';

const line = (costPerUnit: number, quantity: number, priceSource = 'delivery') => ({ quantity, ingredient: { costPerUnit, priceSource } });

describe('recipeCost（材料費）', () => {
  it('単価×分量の合計', () => {
    expect(recipeCost([line(1.2, 100), line(0.5, 30)])).toBeCloseTo(135, 10);
  });
  it('空のレシピは0', () => expect(recipeCost([])).toBe(0));
  it('分量0・単価0の行は0円として足される', () => expect(recipeCost([line(5, 0), line(0, 100)])).toBe(0));
  // 単位を持たない明細（従来の明細）は食材の登録単位で入れた分量として扱う
  it('単位なしの明細は登録単位のまま（kg単価に 150 は 150kg）', () => {
    expect(recipeCost([line(1000, 150)])).toBe(150000);
    expect(recipeCost([line(1000, 0.15)])).toBe(150);
  });
});

describe('単位換算つきの原価', () => {
  const kgIng = { costPerUnit: 1000, unit: 'kg', priceSource: 'delivery' }; // 1,000円/kg
  const mlIng = { costPerUnit: 0.4, unit: 'ml', priceSource: 'delivery' };  // 0.4円/ml（醤油 1L 400円）
  it('kg単価の食材を 150g → 150円', () => {
    expect(lineCost({ quantity: 150, unit: 'g', ingredient: kgIng })).toBe(150);
  });
  it('登録単位と同じ単位を明示しても同じ', () => {
    expect(lineCost({ quantity: 0.15, unit: 'kg', ingredient: kgIng })).toBe(150);
  });
  it('表記ゆれ（グラム・ｇ）も換算', () => {
    expect(lineCost({ quantity: 150, unit: 'グラム', ingredient: kgIng })).toBe(150);
    expect(lineCost({ quantity: 150, unit: 'ｇ', ingredient: kgIng })).toBe(150);
  });
  it('大さじ2 = 30ml → 12円', () => {
    expect(lineCost({ quantity: 2, unit: '大さじ', ingredient: mlIng })).toBeCloseTo(12, 10);
  });
  it('g単価の食材に kg で入れても正しい（0.2kg × 2円/g = 400円）', () => {
    expect(lineCost({ quantity: 0.2, unit: 'kg', ingredient: { costPerUnit: 2, unit: 'g' } })).toBe(400);
  });
  it('換算できない明細は null、レシピ全体も null（過小な原価を出さない）', () => {
    const bad = { quantity: 1, unit: '個', ingredient: kgIng };
    expect(lineCost(bad)).toBeNull();
    expect(recipeCost([{ quantity: 150, unit: 'g', ingredient: kgIng }, bad])).toBeNull();
    expect(unconvertibleCount([bad, { quantity: 150, unit: 'g', ingredient: kgIng }])).toBe(1);
  });
  it('換算できない明細のあるメニューは原価率の集計から外す', () => {
    const ok = { name: 'a', sellingPrice: 550, recipeItems: [{ quantity: 150, unit: 'g', ingredient: kgIng }] };
    const bad = { name: 'b', sellingPrice: 550, recipeItems: [{ quantity: 1, unit: '個', ingredient: kgIng }] };
    expect(hasComputableCost(ok)).toBe(true);
    expect(hasComputableCost(bad)).toBe(false);
    expect(menuProfit(ok)).toEqual({ costPrice: 150, profit: 350, costRate: 30 });
    expect(menuProfit(bad)).toEqual({ costPrice: null, profit: null, costRate: null });
    expect(averageCostRate([ok, bad])).toBe(30);
  });
  it('複数の単位が混ざったメニュー', () => {
    const menu = {
      name: '唐揚げ', sellingPrice: 660, recipeItems: [
        { quantity: 150, unit: 'g', ingredient: kgIng },     // 150円
        { quantity: 2, unit: '大さじ', ingredient: mlIng },  // 12円
        { quantity: 1, unit: '個', ingredient: { costPerUnit: 30, unit: '個' } }, // 30円
      ],
    };
    expect(recipeCost(menu.recipeItems)).toBeCloseTo(192, 10);
    expect(menuProfit(menu)).toEqual({ costPrice: 192, profit: 408, costRate: 32 });
  });
});

describe('costRatePercent（原価率）', () => {
  // 販売価格は税込で渡し、税抜（÷1.1）で割る
  it('通常（税込1,100円 → 税抜1,000円、原価300円で30%）', () => expect(costRatePercent(300, 1100)).toBeCloseTo(30, 10));
  it('税込価格のまま割らない（300 ÷ 1,000 税込 は 33%）', () => expect(costRatePercent(300, 1000)).toBeCloseTo(33, 0));
  it('原価 null（換算できない）は null', () => expect(costRatePercent(null, 1000)).toBeNull());
  it('販売価格0・負・NaNは null（Infinity/NaNを出さない）', () => {
    expect(costRatePercent(300, 0)).toBeNull();
    expect(costRatePercent(300, -100)).toBeNull();
    expect(costRatePercent(300, NaN)).toBeNull();
    expect(costRatePercent(NaN, 1000)).toBeNull();
  });
  it('原価0は0%', () => expect(costRatePercent(0, 1000)).toBe(0));
  it('100%超もそのまま返す（検知用）', () => expect(costRatePercent(1500, 1100)).toBeCloseTo(150, 10));
});

describe('端数処理', () => {
  it('round1 は小数第1位', () => {
    expect(round1(33.333333)).toBe(33.3);
    expect(round1(33.35)).toBe(33.4);
    expect(round1(0)).toBe(0);
  });
  it('menuProfit: 税込1100円/原価333.333 → 原価33.3% 利益666.7', () => {
    const p = menuProfit({ name: 'a', sellingPrice: 1100, recipeItems: [line(1000 / 3, 1)] });
    expect(p).toEqual({ costPrice: 333.3, profit: 666.7, costRate: 33.3 });
  });
  it('menuProfit: 販売価格0は costRate null', () => {
    expect(menuProfit({ name: 'a', sellingPrice: 0, recipeItems: [line(10, 1)] }).costRate).toBeNull();
  });
});

describe('averageCostRate', () => {
  const m = (price: number, cost: number, n = 1) => ({ name: 'x', sellingPrice: price, recipeItems: n ? [line(cost, 1)] : [] });
  it('対象なしは null', () => expect(averageCostRate([])).toBeNull());
  // 販売価格は税込（税込1,100円 = 税抜1,000円）
  it('レシピ無し・価格0のメニューは平均に入れない', () => {
    expect(averageCostRate([m(1100, 300), m(1100, 0, 0), m(0, 100)])).toBe(30);
  });
  it('整数に丸める', () => expect(averageCostRate([m(1100, 300), m(1100, 305)])).toBe(30)); // 30.0,30.5→30.25→30
});

describe('unpricedCount（単価未設定）', () => {
  it('priceSource=unset または単価0を数える', () => {
    expect(unpricedCount([line(0, 10, 'unset'), line(0, 10, 'delivery'), line(2, 10, 'manual')])).toBe(2);
  });
});
