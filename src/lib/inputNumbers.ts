// APIで受け取る数値（数値または数字の文字列）の検証。
// parseFloat は '' → NaN、'12abc' → 12、'Infinity' → Infinity のように曖昧なため使わない。

/** 数値または数字だけの文字列を有限の数値にする。空欄・空白・非数・Infinity は null。 */
export function parseNumberInput(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** 0以上（0を含む） */
export function parseNonNegative(value: unknown): number | null {
  const n = parseNumberInput(value);
  return n !== null && n >= 0 ? n : null;
}

/** 0より大きい */
export function parsePositive(value: unknown): number | null {
  const n = parseNumberInput(value);
  return n !== null && n > 0 ? n : null;
}

export const PAYMENT_METHODS = ['cash', 'cashless', 'transfer', 'other'] as const;
export function isPaymentMethod(value: unknown): value is (typeof PAYMENT_METHODS)[number] {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}
