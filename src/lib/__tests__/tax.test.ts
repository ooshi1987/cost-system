import { describe, expect, it } from 'vitest';
import { excludeTax, isTaxRate, netSellingPrice, netUnitCost, resolveLineIncludesTax } from '../tax';

describe('excludeTax（税抜に直す）', () => {
  it('税込108円・8% → 100円', () => expect(excludeTax(108, true, 8)).toBeCloseTo(100, 10));
  it('税込1,100円・10% → 1,000円', () => expect(excludeTax(1100, true, 10)).toBeCloseTo(1000, 10));
  it('税抜ならそのまま', () => expect(excludeTax(100, false, 8)).toBe(100));
});

describe('netSellingPrice（販売価格は税込・店内10%）', () => {
  it('1,100円 → 1,000円', () => expect(netSellingPrice(1100)).toBeCloseTo(1000, 10));
});

describe('isTaxRate', () => {
  it('8 と 10 だけ', () => {
    expect(isTaxRate(8)).toBe(true);
    expect(isTaxRate(10)).toBe(true);
    expect(isTaxRate(5)).toBe(false);
    expect(isTaxRate('8')).toBe(false);
    expect(isTaxRate(null)).toBe(false);
  });
});

describe('resolveLineIncludesTax（明細が税込か）', () => {
  it('税抜明細の伝票は false', () => expect(resolveLineIncludesTax('exclusive')).toBe(false));
  it('税込明細の伝票は true', () => expect(resolveLineIncludesTax('inclusive')).toBe(true));
  it('混在は明細ごとの指定', () => {
    expect(resolveLineIncludesTax('mixed', true)).toBe(true);
    expect(resolveLineIncludesTax('mixed', false)).toBe(false);
  });
  it('混在で指定なし・不明は null（判断できない）', () => {
    expect(resolveLineIncludesTax('mixed')).toBeNull();
    expect(resolveLineIncludesTax('unknown', true)).toBeNull();
    expect(resolveLineIncludesTax(null)).toBeNull();
  });
});

describe('netUnitCost（仕入明細 → 税抜単価）', () => {
  it('税抜明細: 2kg 1,000円 → 500円/kg', () => {
    expect(netUnitCost({ totalPrice: 1000, quantity: 2, taxRate: 8, priceIncludesTax: false })).toBe(500);
  });
  it('税込明細・8%: 1kg 1,080円 → 1,000円/kg', () => {
    expect(netUnitCost({ totalPrice: 1080, quantity: 1, taxRate: 8, priceIncludesTax: true })).toBeCloseTo(1000, 10);
  });
  it('税込明細・10%（酒類）: 1本 1,100円 → 1,000円/本', () => {
    expect(netUnitCost({ totalPrice: 1100, quantity: 1, taxRate: 10, priceIncludesTax: true })).toBeCloseTo(1000, 10);
  });
  it('税率の記録がない過去分は 8% として扱う', () => {
    expect(netUnitCost({ totalPrice: 1080, quantity: 1, taxRate: null, priceIncludesTax: true })).toBeCloseTo(1000, 10);
  });
  it('税込か判断できない明細は null（税込のまま単価にしない）', () => {
    expect(netUnitCost({ totalPrice: 1080, quantity: 1, taxRate: 8, priceIncludesTax: null })).toBeNull();
  });
  it('数量0は null', () => {
    expect(netUnitCost({ totalPrice: 100, quantity: 0, taxRate: 8, priceIncludesTax: false })).toBeNull();
  });
});
