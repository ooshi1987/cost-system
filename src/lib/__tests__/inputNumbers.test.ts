import { describe, expect, it } from 'vitest';
import { isPaymentMethod, parseNonNegative, parseNumberInput, parsePositive } from '../inputNumbers';

describe('parseNumberInput（空欄・非数の扱い）', () => {
  it.each([[0, 0], [1.5, 1.5], ['3.5', 3.5], [' 12 ', 12], ['0', 0], ['-2', -2], ['1e3', 1000]])('%j → %j', (v, want) => expect(parseNumberInput(v)).toBe(want));
  it.each(['', '  ', 'abc', '12abc', NaN, Infinity, -Infinity, 'Infinity', null, undefined, {}, [], true])('null: %j', (v) => expect(parseNumberInput(v)).toBeNull());
});
describe('parseNonNegative / parsePositive', () => {
  it('0 は非負OK・正はNG', () => { expect(parseNonNegative('0')).toBe(0); expect(parsePositive('0')).toBeNull(); });
  it('負はどちらもNG', () => { expect(parseNonNegative(-0.01)).toBeNull(); expect(parsePositive('-1')).toBeNull(); });
  it('小数の分量（0.15）', () => expect(parsePositive('0.15')).toBe(0.15));
});
describe('isPaymentMethod', () => {
  it.each(['cash', 'cashless', 'transfer', 'other'])('正: %s', (v) => expect(isPaymentMethod(v)).toBe(true));
  it.each(['bitcoin', '', null, undefined, 1])('誤: %j', (v) => expect(isPaymentMethod(v)).toBe(false));
});
