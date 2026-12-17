import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth } from '@/lib/auth';
import { parsePositive } from '@/lib/inputNumbers';
import { resolveRecipeUnit } from '@/lib/units';

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const menuItemId = searchParams.get('menuItemId');
    if (!menuItemId) return NextResponse.json({ error: 'menuItemId is required' }, { status: 400 });

    const menuItem = await prisma.menuItem.findFirst({ where: { id: menuItemId, storeId: auth.storeId } });
    if (!menuItem) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const recipeItems = await prisma.recipeItem.findMany({
      where: { menuItemId },
      include: {
        ingredient: {
          include: {
            deliveryItems: {
              orderBy: { deliverySlip: { createdAt: 'desc' } },
              take: 1,
              include: { deliverySlip: { select: { createdAt: true, vendor: true } } },
            },
          },
        },
      },
    });

    const targetSetting = await prisma.settings.findUnique({ where: { storeId_key: { storeId: auth.storeId, key: 'target_cost_rate' } } });
    const targetCostRate = targetSetting ? parseFloat(targetSetting.value) : 30;

    return NextResponse.json({ menuItem, recipeItems, targetCostRate });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to fetch recipe' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { menuItemId, ingredientId, quantity, unit } = await request.json();
    if (!menuItemId || !ingredientId || quantity === undefined) {
      return NextResponse.json({ error: 'menuItemId, ingredientId, quantity は必須です' }, { status: 400 });
    }

    const parsedQuantity = parsePositive(quantity);
    if (parsedQuantity === null) return NextResponse.json({ error: '分量は0より大きい数値で入力してください' }, { status: 400 });

    // 所有権チェック
    const [menuItem, ingredient] = await Promise.all([
      prisma.menuItem.findFirst({ where: { id: menuItemId, storeId: auth.storeId } }),
      prisma.ingredient.findFirst({ where: { id: ingredientId, storeId: auth.storeId } }),
    ]);
    if (!menuItem || !ingredient) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const resolvedUnit = resolveRecipeUnit(unit, ingredient.unit);
    if (!resolvedUnit.ok) return NextResponse.json({ error: resolvedUnit.error }, { status: 400 });

    const recipeItem = await prisma.recipeItem.create({
      data: { menuItemId, ingredientId, quantity: parsedQuantity, unit: resolvedUnit.unit },
      include: { ingredient: true, menuItem: true },
    });
    return NextResponse.json(recipeItem, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to create recipe item' }, { status: 500 });
  }
}
