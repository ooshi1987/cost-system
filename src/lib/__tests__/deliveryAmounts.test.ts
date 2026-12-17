import { describe, expect, it } from 'vitest';
import {
  calculateReceiptAmounts, getDeliveryDocumentDate, getDeliveryPurchaseTotal, getJapanMonthWindows,
  isDocumentDate, isNonNegativeAmount, japanDateKey, readReceiptMetadata,
} from '../deliveryAmounts';

const raw = (receipt: object) => JSON.stringify({ version: 2, items: [], receipt });

describe('japanDateKey（日本時間の暦日）', () => {
  it('UTC 15:00 は日本時間で翌日', () => expect(japanDateKey('2026-12-31T15:00:00Z')).toBe('2027-01-01'));
  it('UTC 14:59 は同日', () => expect(japanDateKey('2026-12-31T14:59:59Z')).toBe('2026-12-31'));
  it('JST 正午指定はUTCでも同じ日', () => expect(japanDateKey(new Date('2027-01-05T12:00:00+09:00'))).toBe('2027-01-05'));
  it('うるう日', () => expect(japanDateKey('2028-02-29T00:00:00+09:00')).toBe('2028-02-29'));
});

describe('isDocumentDate', () => {
  it.each(['2027-01-31', '2028-02-29'])('正: %s', (d) => expect(isDocumentDate(d)).toBe(true));
  it.each(['2027-02-29', '2027-13-01', '2027-1-1', '0000-01-01', '', '2027-01-01T00:00', null, undefined, 20270101])('誤: %s', (d) => expect(isDocumentDate(d)).toBe(false));
});

describe('getJapanMonthWindows', () => {
  it('年またぎ（2027-01 から6か月）', () => {
    const w = getJapanMonthWindows(new Date('2027-01-15T00:00:00+09:00'), 6);
    expect(w.map((m) => m.key)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
    expect(w[5].start.toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect(w[5].end.toISOString()).toBe('2027-01-31T15:00:00.000Z');
    expect(w[5].label).toBe('1月');
  });
  it('月末のJST深夜（UTCでは前月）でも当月', () => {
    const w = getJapanMonthWindows(new Date('2026-12-31T16:00:00Z'), 1); // JST 2027-01-01 01:00
    expect(w[0].key).toBe('2027-01');
  });
  it('各月の end は次月の start と連続', () => {
    const w = getJapanMonthWindows(new Date('2027-03-10T00:00:00+09:00'), 6);
    for (let i = 0; i < 5; i++) expect(w[i].end.getTime()).toBe(w[i + 1].start.getTime());
  });
});

describe('calculateReceiptAmounts（税込/税抜の照合）', () => {
  it('税抜明細 + 外税 = 税込合計', () => {
    const r = calculateReceiptAmounts([{ totalPrice: 1000 }, { totalPrice: 500 }], 1650, 150);
    expect(r).toEqual({ itemsTotal: 1500, calculatedTotal: 1650, difference: 0 });
  });
  it('税込明細（外税0）', () => {
    expect(calculateReceiptAmounts([{ totalPrice: 1080 }], 1080, 0).difference).toBe(0);
  });
  it('浮動小数点の誤差を丸める（0.1+0.2）', () => {
    const r = calculateReceiptAmounts([{ totalPrice: 0.1 }, { totalPrice: 0.2 }], 0.3, 0);
    expect(r.itemsTotal).toBe(0.3);
    expect(r.difference).toBe(0);
  });
  it('差額は 税込合計 − (明細+外税)', () => {
    expect(calculateReceiptAmounts([{ totalPrice: 1000 }], 1100, 90).difference).toBe(10);
  });
  it('外税/税込合計が未入力(null)なら差額は null', () => {
    expect(calculateReceiptAmounts([{ totalPrice: 1000 }], null, null)).toEqual({ itemsTotal: 1000, calculatedTotal: null, difference: null });
    expect(calculateReceiptAmounts([{ totalPrice: 1000 }], null, 100).difference).toBeNull();
  });
  it('明細0件は合計0', () => expect(calculateReceiptAmounts([], 0, 0)).toEqual({ itemsTotal: 0, calculatedTotal: 0, difference: 0 }));
});

describe('readReceiptMetadata', () => {
  const ok = { statedTotal: 1650, externalTax: 150, taxBasis: 'exclusive', documentDate: '2027-01-05' };
  it('v2 を読む', () => expect(readReceiptMetadata(raw(ok))).toEqual(ok));
  it('旧形式（配列）・null・壊れたJSONは null', () => {
    expect(readReceiptMetadata('[]')).toBeNull();
    expect(readReceiptMetadata(null)).toBeNull();
    expect(readReceiptMetadata('{bad')).toBeNull();
    expect(readReceiptMetadata('')).toBeNull();
  });
  it('負の金額・不正な税区分は null', () => {
    expect(readReceiptMetadata(raw({ ...ok, statedTotal: -1 }))).toBeNull();
    expect(readReceiptMetadata(raw({ ...ok, taxBasis: 'x' }))).toBeNull();
    expect(readReceiptMetadata(raw({ ...ok, externalTax: '150' }))).toBeNull();
  });
  it('不正な日付だけ落として他は残す', () => {
    expect(readReceiptMetadata(raw({ ...ok, documentDate: '2027-02-30' }))).toEqual({ statedTotal: 1650, externalTax: 150, taxBasis: 'exclusive' });
  });
  it('税込合計0は有効（0円伝票）', () => expect(readReceiptMetadata(raw({ ...ok, statedTotal: 0, externalTax: 0 }))).not.toBeNull());
});

describe('伝票の日付・合計', () => {
  const items = [{ totalPrice: 1000 }, { totalPrice: 500 }];
  it('原本の日付があれば優先', () => {
    expect(getDeliveryDocumentDate({ ocrRawData: raw({ statedTotal: 1, externalTax: 0, taxBasis: 'inclusive', documentDate: '2027-01-04' }), createdAt: new Date('2027-01-10T00:00:00Z') })).toBe('2027-01-04');
  });
  it('無ければ登録日（日本時間）。UTC 16:00 は翌日', () => {
    expect(getDeliveryDocumentDate({ ocrRawData: null, createdAt: new Date('2027-01-09T16:00:00Z') })).toBe('2027-01-10');
  });
  it('仕入合計: v2 は税込合計、旧形式は明細合計', () => {
    expect(getDeliveryPurchaseTotal({ ocrRawData: raw({ statedTotal: 1650, externalTax: 150, taxBasis: 'exclusive' }), deliveryItems: items })).toBe(1650);
    expect(getDeliveryPurchaseTotal({ ocrRawData: '[]', deliveryItems: items })).toBe(1500);
    expect(getDeliveryPurchaseTotal({ ocrRawData: null, deliveryItems: [] })).toBe(0);
  });
});

describe('isNonNegativeAmount', () => {
  it.each([0, 1, 0.5])('正: %s', (v) => expect(isNonNegativeAmount(v)).toBe(true));
  it.each([-1, NaN, Infinity, '1', null, undefined])('誤: %s', (v) => expect(isNonNegativeAmount(v)).toBe(false));
});
