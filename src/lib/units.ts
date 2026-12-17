// レシピ分量の単位換算。DB・環境変数にはアクセスしない。
//
// 食材の単価は「円/食材の登録単位」（仕入伝票の単位がそのまま登録単位になる）。
// レシピの分量は別の単位（例: 食材は kg、レシピは g）で入れてよく、原価計算のときに
// 食材の登録単位へ換算する。
//
// 換算できるのは同じ種類どうしだけ:
//   重さ  mg / g / kg
//   容量  ml(cc) / L / 小さじ(5ml) / 大さじ(15ml) / カップ(200ml)
// 個・本・パックなどの数える単位は、同じ単位どうし（例: 本→本）だけ。
// 重さ↔容量（比重が食材ごとに違う）や 個↔g は換算しない（null を返す）。

type Dimension = 'mass' | 'volume';

interface KnownUnit {
  label: string; // 画面・DBに保存する表記
  dimension: Dimension;
  factor: number; // 基準単位（g または ml）に対する倍率
}

const KNOWN_UNITS: readonly KnownUnit[] = [
  { label: 'g', dimension: 'mass', factor: 1 },
  { label: 'kg', dimension: 'mass', factor: 1000 },
  { label: 'mg', dimension: 'mass', factor: 0.001 },
  { label: 'ml', dimension: 'volume', factor: 1 },
  { label: 'L', dimension: 'volume', factor: 1000 },
  { label: '小さじ', dimension: 'volume', factor: 5 },
  { label: '大さじ', dimension: 'volume', factor: 15 },
  { label: 'カップ', dimension: 'volume', factor: 200 },
];

// 表記ゆれ → 正式表記。キーは NFKC 正規化・小文字化・空白除去後の文字列。
const ALIASES: Record<string, string> = {
  mg: 'mg', ミリグラム: 'mg',
  g: 'g', gr: 'g', グラム: 'g',
  kg: 'kg', キロ: 'kg', キログラム: 'kg', キロg: 'kg',
  ml: 'ml', cc: 'ml', ミリリットル: 'ml',
  l: 'L', リットル: 'L',
  小さじ: '小さじ', 小匙: '小さじ', tsp: '小さじ',
  大さじ: '大さじ', 大匙: '大さじ', tbsp: '大さじ',
  カップ: 'カップ', cup: 'カップ',
};

function cleanup(unit: string): string {
  return unit.normalize('NFKC').replace(/\s+/gu, '').toLowerCase();
}

export interface NormalizedUnit {
  /** 保存・表示に使う表記（既知の単位は正式表記、それ以外は入力を整えたもの） */
  label: string;
  /** 換算の種類。数える単位は 'count:<表記>'（同じ表記どうしだけ換算できる） */
  kind: string;
  /** 基準単位に対する倍率（数える単位は 1） */
  factor: number;
}

/** 単位の表記を整える。空・非文字列は null。 */
export function normalizeUnit(unit: unknown): NormalizedUnit | null {
  if (typeof unit !== 'string') return null;
  const key = cleanup(unit);
  if (!key || key.length > 20) return null;
  const aliasLabel = ALIASES[key];
  const known = aliasLabel ? KNOWN_UNITS.find((u) => u.label === aliasLabel) : undefined;
  if (known) return { label: known.label, kind: known.dimension, factor: known.factor };
  const label = unit.normalize('NFKC').trim();
  return { label, kind: `count:${key}`, factor: 1 };
}

/**
 * 分量を別の単位に換算する。例: convertQuantity(150, 'g', 'kg') → 0.15
 * 換算できない組み合わせ（g→個、g→ml など）や不正な値は null。
 */
export function convertQuantity(quantity: number, from: unknown, to: unknown): number | null {
  if (!Number.isFinite(quantity)) return null;
  const f = normalizeUnit(from);
  const t = normalizeUnit(to);
  if (!f || !t || f.kind !== t.kind) return null;
  if (f.factor === t.factor) return quantity;
  // 誤差を抑えるため、整数倍の側で掛けてから割る（150 g → 0.15 kg がぴったりになる）
  return (quantity * f.factor) / t.factor;
}

/** 2つの単位が換算できるか */
export function isConvertible(from: unknown, to: unknown): boolean {
  return convertQuantity(1, from, to) !== null;
}

/**
 * 食材の登録単位に対して、レシピで選べる単位の一覧（先頭は登録単位そのもの）。
 * 数える単位なら登録単位だけ。
 */
export function selectableUnits(ingredientUnit: unknown): string[] {
  const base = normalizeUnit(ingredientUnit);
  if (!base) return [];
  if (base.kind.startsWith('count:')) return [base.label];
  const others = KNOWN_UNITS.filter((u) => u.dimension === base.kind && u.label !== base.label).map((u) => u.label);
  return [base.label, ...others];
}

/**
 * APIで受け取ったレシピ明細の単位を検証して、保存する値を返す。
 * - 未指定・空欄 → null（食材の登録単位で入れた分量として扱う）
 * - 食材の登録単位と換算できる → 正式表記（例 'グラム' → 'g'）
 * - 換算できない → error（例: 食材が kg なのに 個）
 */
export function resolveRecipeUnit(
  input: unknown,
  ingredientUnit: string,
): { ok: true; unit: string | null } | { ok: false; error: string } {
  if (input === undefined || input === null || (typeof input === 'string' && input.trim() === '')) {
    return { ok: true, unit: null };
  }
  const normalized = normalizeUnit(input);
  if (!normalized) return { ok: false, error: '分量の単位が正しくありません' };
  if (!isConvertible(normalized.label, ingredientUnit)) {
    return {
      ok: false,
      error: `この食材は「${ingredientUnit}」で登録されています。「${normalized.label}」からは換算できないため、${selectableUnits(ingredientUnit).join('・') || ingredientUnit} のどれかで入力してください`,
    };
  }
  return { ok: true, unit: normalized.label };
}
