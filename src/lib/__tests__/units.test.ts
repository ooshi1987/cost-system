import { describe, expect, it } from 'vitest';
import { convertQuantity, isConvertible, normalizeUnit, resolveRecipeUnit, selectableUnits } from '../units';

describe('normalizeUnit（表記ゆれ）', () => {
  it('全角・大文字・空白・カタカナ表記をそろえる', () => {
    expect(normalizeUnit('ｋｇ')?.label).toBe('kg');
    expect(normalizeUnit(' KG ')?.label).toBe('kg');
    expect(normalizeUnit('キロ')?.label).toBe('kg');
    expect(normalizeUnit('グラム')?.label).toBe('g');
    expect(normalizeUnit('cc')?.label).toBe('ml');
    expect(normalizeUnit('ｍｌ')?.label).toBe('ml');
    expect(normalizeUnit('ℓ')?.label).toBe('L');
    expect(normalizeUnit('大匙')?.label).toBe('大さじ');
  });
  it('数える単位はそのまま（同じ単位どうしだけ換算）', () => {
    expect(normalizeUnit('パック')).toEqual({ label: 'パック', kind: 'count:パック', factor: 1 });
  });
  it('空・非文字列は null', () => {
    expect(normalizeUnit('')).toBeNull();
    expect(normalizeUnit('   ')).toBeNull();
    expect(normalizeUnit(undefined)).toBeNull();
    expect(normalizeUnit(3)).toBeNull();
  });
});

describe('convertQuantity（換算）', () => {
  it('g↔kg（1000倍のずれを防ぐ）', () => {
    expect(convertQuantity(150, 'g', 'kg')).toBe(0.15);
    expect(convertQuantity(0.15, 'kg', 'g')).toBe(150);
    expect(convertQuantity(2.5, 'kg', 'g')).toBe(2500);
    expect(convertQuantity(500, 'mg', 'g')).toBe(0.5);
  });
  it('ml↔L・大さじ・小さじ・カップ', () => {
    expect(convertQuantity(200, 'ml', 'L')).toBe(0.2);
    expect(convertQuantity(1.8, 'L', 'ml')).toBe(1800);
    expect(convertQuantity(2, '大さじ', 'ml')).toBe(30);
    expect(convertQuantity(1, '小さじ', 'ml')).toBe(5);
    expect(convertQuantity(1, 'カップ', 'ml')).toBe(200);
    expect(convertQuantity(30, 'cc', '大さじ')).toBe(2);
  });
  it('同じ単位はそのまま', () => {
    expect(convertQuantity(3, '本', '本')).toBe(3);
    expect(convertQuantity(3, 'g', 'g')).toBe(3);
  });
  it('換算できない組み合わせは null（重さ↔容量、g↔個、別の数える単位）', () => {
    expect(convertQuantity(1, 'g', 'ml')).toBeNull();
    expect(convertQuantity(1, 'g', '個')).toBeNull();
    expect(convertQuantity(1, '本', '個')).toBeNull();
    expect(convertQuantity(1, '', 'g')).toBeNull();
    expect(convertQuantity(NaN, 'g', 'kg')).toBeNull();
  });
  it('isConvertible', () => {
    expect(isConvertible('g', 'kg')).toBe(true);
    expect(isConvertible('g', '個')).toBe(false);
  });
});

describe('selectableUnits（画面の単位選択肢）', () => {
  it('先頭は食材の登録単位', () => {
    expect(selectableUnits('kg')).toEqual(['kg', 'g', 'mg']);
    expect(selectableUnits('ml')).toEqual(['ml', 'L', '小さじ', '大さじ', 'カップ']);
  });
  it('数える単位はその単位だけ', () => expect(selectableUnits('個')).toEqual(['個']));
  it('空は空配列', () => expect(selectableUnits('')).toEqual([]));
});

describe('resolveRecipeUnit（APIの単位検証）', () => {
  it('未指定・空欄は null（食材の登録単位）', () => {
    expect(resolveRecipeUnit(undefined, 'kg')).toEqual({ ok: true, unit: null });
    expect(resolveRecipeUnit('', 'kg')).toEqual({ ok: true, unit: null });
    expect(resolveRecipeUnit(null, 'kg')).toEqual({ ok: true, unit: null });
  });
  it('換算できる単位は正式表記で保存', () => {
    expect(resolveRecipeUnit('グラム', 'kg')).toEqual({ ok: true, unit: 'g' });
    expect(resolveRecipeUnit('大さじ', 'ml')).toEqual({ ok: true, unit: '大さじ' });
  });
  it('換算できない単位はエラー', () => {
    const r = resolveRecipeUnit('個', 'kg');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('kg');
  });
  it('数値など文字列以外はエラー', () => expect(resolveRecipeUnit(5, 'kg').ok).toBe(false));
});
