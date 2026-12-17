import { describe, expect, it } from 'vitest';
import { averageCostRate, costRatePercent, menuProfit, recipeCost, round1, unpricedCount } from '../menuCost';

const line = (costPerUnit: number, quantity: number, priceSource = 'delivery') => ({ quantity, ingredient: { costPerUnit, priceSource } });

describe('recipeCost（材料費）', () => {
  it('単価×分量の合計', () => {
    expect(recipeCost([line(1.2, 100), line(0.5, 30)])).toBeCloseTo(135, 10);
  });
  it('空のレシピは0', () => expect(recipeCost([])).toBe(0));
  it('分量0・単価0の行は0円として足される', () => expect(recipeCost([line(5, 0), line(0, 100)])).toBe(0));
  // 単位換算: 仕入が kg 単価（1,000円/kg）で登録されたら、分量も kg で入れる前提
  it('kg単価の食材に 150 と入れると 150kg 扱い（g↔kg換算はしない）', () => {
    expect(recipeCost([line(1000, 150)])).toBe(150000);
    expect(recipeCost([line(1000, 0.15)])).toBe(150);
  });
});

describe('costRatePercent（原価率）', () => {
  it('通常', () => expect(costRatePercent(300, 1000)).toBe(30));
  it('販売価格0・負・NaNは null（Infinity/NaNを出さない）', () => {
    expect(costRatePercent(300, 0)).toBeNull();
    expect(costRatePercent(300, -100)).toBeNull();
    expect(costRatePercent(300, NaN)).toBeNull();
    expect(costRatePercent(NaN, 1000)).toBeNull();
  });
  it('原価0は0%', () => expect(costRatePercent(0, 1000)).toBe(0));
  it('100%超もそのまま返す（検知用）', () => expect(costRatePercent(1500, 1000)).toBe(150));
});

describe('端数処理', () => {
  it('round1 は小数第1位', () => {
    expect(round1(33.333333)).toBe(33.3);
    expect(round1(33.35)).toBe(33.4);
    expect(round1(0)).toBe(0);
  });
  it('menuProfit: 1000円/原価333.333 → 原価33.3% 利益666.7', () => {
    const p = menuProfit({ name: 'a', sellingPrice: 1000, recipeItems: [line(1000 / 3, 1)] });
    expect(p).toEqual({ costPrice: 333.3, profit: 666.7, costRate: 33.3 });
  });
  it('menuProfit: 販売価格0は costRate null', () => {
    expect(menuProfit({ name: 'a', sellingPrice: 0, recipeItems: [line(10, 1)] }).costRate).toBeNull();
  });
});

describe('averageCostRate', () => {
  const m = (price: number, cost: number, n = 1) => ({ name: 'x', sellingPrice: price, recipeItems: n ? [line(cost, 1)] : [] });
  it('対象なしは null', () => expect(averageCostRate([])).toBeNull());
  it('レシピ無し・価格0のメニューは平均に入れない', () => {
    expect(averageCostRate([m(1000, 300), m(1000, 0, 0), m(0, 100)])).toBe(30);
  });
  it('整数に丸める', () => expect(averageCostRate([m(1000, 300), m(1000, 305)])).toBe(30)); // 30.0,30.5→30.25→30
});

describe('unpricedCount（単価未設定）', () => {
  it('priceSource=unset または単価0を数える', () => {
    expect(unpricedCount([line(0, 10, 'unset'), line(0, 10, 'delivery'), line(2, 10, 'manual')])).toBe(2);
  });
});
