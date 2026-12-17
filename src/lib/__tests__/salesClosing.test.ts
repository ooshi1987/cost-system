import { describe, expect, it } from 'vitest';
import { closingMemo, isSalesAmount, parseSalesClosing, salesDifference } from '../salesClosing';

const NOW = new Date('2027-01-10T10:00:00+09:00');
const base = () => ({
  businessDate: '2027-01-09', statedTotal: 10000, customerCount: 12, confirmed: true,
  items: [
    { method: 'cash', label: '現金', amount: 6000, needsReview: false },
    { method: 'cashless', label: 'クレジット', amount: 4000, needsReview: false },
  ],
});

describe('isSalesAmount', () => {
  it.each([0, 1, 1980, 1234.56, 1_000_000_000])('正: %s', (v) => expect(isSalesAmount(v)).toBe(true));
  it.each([-1, NaN, Infinity, 1.005, 1_000_000_001, '100', null, undefined])('誤: %s', (v) => expect(isSalesAmount(v)).toBe(false));
  it('実運用で起こりうる大きめの小数（123456789.12）も受け付ける', () => expect(isSalesAmount(123456789.12)).toBe(true));
});

describe('salesDifference（売上合計と内訳の差）', () => {
  it('一致なら0', () => expect(salesDifference(10000, base().items as never)).toBe(0));
  it('小数の誤差が出ない（0.1+0.2 vs 0.3）', () => {
    const items = [{ method: 'cash', label: 'a', amount: 0.1, needsReview: false }, { method: 'cash', label: 'b', amount: 0.2, needsReview: false }] as never;
    expect(salesDifference(0.3, items)).toBe(0);
  });
  it('内訳不足は正、超過は負', () => {
    expect(salesDifference(10100, base().items as never)).toBe(100);
    expect(salesDifference(9900, base().items as never)).toBe(-100);
  });
});

describe('closingMemo', () => {
  it('客数と差額', () => {
    const d = { ...base(), statedTotal: 10100 } as never;
    expect(closingMemo(d)).toBe('客数 12名 / 売上合計と決済内訳の差額 +100円（原本確認済み・要確認）');
  });
  it('客数0名は表示（nullとは区別）', () => expect(closingMemo({ ...base(), customerCount: 0 } as never)).toBe('客数 0名'));
  it('客数なし・差額なしは null', () => expect(closingMemo({ ...base(), customerCount: null } as never)).toBeNull());
});

describe('parseSalesClosing', () => {
  it('正常系', () => {
    const r = parseSalesClosing(base(), NOW);
    expect('data' in r && r.data.items).toHaveLength(2);
  });
  it('今日はOK／明日（未来）はNG', () => {
    expect('data' in parseSalesClosing({ ...base(), businessDate: '2027-01-10' }, NOW)).toBe(true);
    expect('error' in parseSalesClosing({ ...base(), businessDate: '2027-01-11' }, NOW)).toBe(true);
  });
  it('日本時間の深夜0時過ぎ（UTCでは前日）でも「今日」を受け付ける', () => {
    const justAfterMidnightJst = new Date('2027-01-09T15:30:00Z'); // JST 01-10 00:30
    expect('data' in parseSalesClosing({ ...base(), businessDate: '2027-01-10' }, justAfterMidnightJst)).toBe(true);
  });
  it('売上0円の日（定休日など）も保存できる', () => {
    const r = parseSalesClosing({ ...base(), statedTotal: 0, customerCount: 0, items: [{ method: 'cash', label: '現金', amount: 0, needsReview: false }] }, NOW);
    expect('data' in r).toBe(true);
  });
  it.each([
    ['合計が空欄(null)', { statedTotal: null }],
    ['合計が文字列', { statedTotal: '10000' }],
    ['合計が負', { statedTotal: -1 }],
    ['確認チェックなし', { confirmed: false }],
    ['客数が小数', { customerCount: 1.5 }],
    ['客数が負', { customerCount: -1 }],
    ['内訳が空', { items: [] }],
    ['内訳の方法が不正', { items: [{ method: 'bitcoin', label: 'x', amount: 1, needsReview: false }] }],
    ['内訳の名前が空白', { items: [{ method: 'cash', label: '  ', amount: 1, needsReview: false }] }],
    ['内訳の金額がNaN（空欄）', { items: [{ method: 'cash', label: 'x', amount: NaN, needsReview: false }] }],
    ['営業日が不正', { businessDate: '2027-02-30' }],
  ])('拒否: %s', (_n, patch) => {
    expect('error' in parseSalesClosing({ ...base(), ...patch }, NOW)).toBe(true);
  });
  it('客数の空欄は null で受け付け、undefined（キー欠落）は拒否', () => {
    expect('data' in parseSalesClosing({ ...base(), customerCount: null }, NOW)).toBe(true);
    const { customerCount: _omit, ...rest } = base();
    void _omit;
    expect('error' in parseSalesClosing(rest, NOW)).toBe(true);
  });
  it('ラベルは前後の空白を除去', () => {
    const r = parseSalesClosing({ ...base(), items: [{ method: 'cash', label: ' 現金 ', amount: 10000, needsReview: false }] }, NOW);
    expect('data' in r && r.data.items[0].label).toBe('現金');
  });
  it('null/配列/文字列は拒否', () => {
    for (const v of [null, [], 'x', 1]) expect('error' in parseSalesClosing(v, NOW)).toBe(true);
  });
});
