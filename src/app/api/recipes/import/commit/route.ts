import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth } from '@/lib/auth';
import { getEffectivePlan } from '@/lib/stripe';
import { UserFacingError, userFacingMessage } from '@/lib/apiError';
import { convertQuantity, normalizeUnit, resolveRecipeUnit } from '@/lib/units';

interface CommitItem {
  name: string;
  qty: number | null;
  unit: string;          // 分量の単位
  costUnit?: string;     // 単価（unitCost）の単位。未指定なら unit
  unitCost: number | null;
  ingredientId: string | null;
}

interface CommitRecipe {
  mode: 'new' | 'matched';
  menuItemId: string | null;
  menuName: string;
  sellPrice: number | null;
  items: CommitItem[];
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const storeId = auth.storeId;

    const { recipes } = (await request.json()) as { recipes: CommitRecipe[] };
    if (!recipes || !Array.isArray(recipes) || recipes.length === 0) {
      return NextResponse.json({ error: '登録するレシピがありません' }, { status: 400 });
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { plan: true, isInternal: true } });
    const plan = getEffectivePlan(tenant?.plan, tenant?.isInternal);
    let menuItemCount = plan.menuItems === Infinity ? 0 : await prisma.menuItem.count({ where: { storeId } });

    const results: { index: number; success: boolean; menuItemId?: string; error?: string }[] = [];

    for (let index = 0; index < recipes.length; index++) {
      const recipe = recipes[index];
      try {
        if (recipe.mode === 'new' && !recipe.menuName.trim()) {
          throw new UserFacingError('メニュー名を入力してください');
        }
        if (recipe.mode === 'matched' && !recipe.menuItemId) {
          throw new UserFacingError('振り分け先メニューが未選択です');
        }
        if (recipe.mode === 'new' && plan.menuItems !== Infinity && menuItemCount >= plan.menuItems) {
          throw new UserFacingError(`${plan.name}プランではメニューは${plan.menuItems}品まで登録できます。`);
        }

        const menuItemId = await prisma.$transaction(async (tx) => {
          let targetMenuItemId: string;

          if (recipe.mode === 'new') {
            const created = await tx.menuItem.create({
              data: { storeId, name: recipe.menuName.trim(), sellingPrice: recipe.sellPrice ?? 0 },
            });
            targetMenuItemId = created.id;
          } else {
            const existing = await tx.menuItem.findFirst({ where: { id: recipe.menuItemId!, storeId } });
            if (!existing) throw new UserFacingError('振り分け先メニューが見つかりません');
            if (recipe.sellPrice !== null && recipe.sellPrice !== undefined) {
              await tx.menuItem.update({ where: { id: existing.id }, data: { sellingPrice: recipe.sellPrice } });
            }
            await tx.recipeItem.deleteMany({ where: { menuItemId: existing.id } });
            targetMenuItemId = existing.id;
          }

          for (const item of recipe.items) {
            if (!item.name.trim()) continue;
            const name = item.name.trim();
            const qtyUnit = normalizeUnit(item.unit)?.label ?? null;
            const costUnit = normalizeUnit(item.costUnit)?.label ?? qtyUnit;

            let ingredientId = item.ingredientId;
            let existingIngredient = ingredientId
              ? await tx.ingredient.findFirst({ where: { id: ingredientId, storeId } })
              : null;
            if (ingredientId && !existingIngredient) ingredientId = null;
            if (!ingredientId) {
              existingIngredient = await tx.ingredient.findFirst({ where: { storeId, name } });
              if (existingIngredient) ingredientId = existingIngredient.id;
            }

            let recipeUnit: string | null = null;
            if (existingIngredient) {
              // 分量の単位が食材の登録単位と違えば換算して計算する。換算できなければ登録しない（1000倍などの誤計算を防ぐ）
              const resolved = resolveRecipeUnit(qtyUnit, existingIngredient.unit);
              if (!resolved.ok) throw new UserFacingError(`「${name}」: ${resolved.error}`);
              recipeUnit = resolved.unit;

              // プレビューで単価を上書きした場合は手入力単価として反映（単価の単位を登録単位あたりに直す）
              if (item.unitCost !== null && item.unitCost !== undefined) {
                const perOne = costUnit ? convertQuantity(1, existingIngredient.unit, costUnit) : 1;
                if (perOne === null) {
                  throw new UserFacingError(`「${name}」: 単価の単位「${costUnit}」を登録単位「${existingIngredient.unit}」に換算できません`);
                }
                const costPerIngredientUnit = item.unitCost * perOne;
                if (costPerIngredientUnit !== existingIngredient.costPerUnit) {
                  await tx.ingredient.update({
                    where: { id: existingIngredient.id },
                    data: { costPerUnit: costPerIngredientUnit, priceSource: 'manual' },
                  });
                }
              }
            } else {
              // 新しい食材は分量の単位で登録する。単価が別の単位なら分量の単位あたりに直す
              const ingredientUnit = qtyUnit ?? costUnit ?? 'g';
              let costPerUnit = item.unitCost ?? 0;
              if (item.unitCost !== null && item.unitCost !== undefined && costUnit && costUnit !== ingredientUnit) {
                const perOne = convertQuantity(1, ingredientUnit, costUnit);
                if (perOne === null) {
                  throw new UserFacingError(`「${name}」: 単価の単位「${costUnit}」を分量の単位「${ingredientUnit}」に換算できません`);
                }
                costPerUnit = item.unitCost * perOne;
              }
              const created = await tx.ingredient.create({
                data: {
                  storeId,
                  name,
                  unit: ingredientUnit,
                  costPerUnit,
                  priceSource: costPerUnit > 0 ? 'manual' : 'unset',
                },
              });
              ingredientId = created.id;
              recipeUnit = ingredientUnit;
            }

            await tx.recipeItem.create({
              data: { menuItemId: targetMenuItemId, ingredientId: ingredientId!, quantity: item.qty ?? 0, unit: recipeUnit },
            });
          }

          return targetMenuItemId;
        });

        if (recipe.mode === 'new') menuItemCount++;
        results.push({ index, success: true, menuItemId });
      } catch (err) {
        results.push({ index, success: false, error: userFacingMessage(err, '登録に失敗しました') });
      }
    }

    return NextResponse.json({ results });
  } catch (error) {
    console.error('Recipe import commit error:', error);
    return NextResponse.json({ error: '一括登録に失敗しました' }, { status: 500 });
  }
}
