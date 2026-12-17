import { describe, expect, it } from 'vitest';
import { parsePrintedQuantity } from '../receiptQuantity';

describe('parsePrintedQuantity（原本の数量・単位）', () => {
  it.each([
    ['2 kg', 2, 'kg'], ['2kg', 2, 'kg'], ['2.5kg', 2.5, 'kg'], ['1,000g', 1000, 'g'],
    ['３本', 3, '本'], ['１．５ｋｇ', 1.5, 'kg'], ['  10 個 ', 10, '個'], ['500ml', 500, 'ml'],
  ])('%s', (input, q, u) => expect(parsePrintedQuantity(input)).toEqual({ quantity: q, unit: u }));

  it.each([
    '', '  ', '2', 'kg', '0kg', '0.0 本', '-2kg', '2kg 3本', '2 3 本', '1,5kg', 'abc', '2kg.',
  ])('推測せず null: %j', (input) => expect(parsePrintedQuantity(input)).toBeNull());

  it('文字列以外・長すぎる入力は null', () => {
    for (const v of [null, undefined, 2, {}, 'x'.repeat(101)]) expect(parsePrintedQuantity(v)).toBeNull();
  });
});
