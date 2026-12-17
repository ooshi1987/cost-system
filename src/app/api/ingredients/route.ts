import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth, isOwner } from '@/lib/auth';
import { parseNonNegative } from '@/lib/inputNumbers';
import { getEffectivePlan } from '@/lib/stripe';

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');

    const ingredients = await prisma.ingredient.findMany({
      where: { storeId: auth.storeId, ...(type ? { type } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return NextResponse.json(ingredients);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to fetch ingredients' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const { name, unit, costPerUnit, type, category, sortOrder } = body;
    if (!name || !unit || costPerUnit === undefined) {
      return NextResponse.json({ error: 'name, unit, costPerUnit は必須です' }, { status: 400 });
    }

    const parsedCost = parseNonNegative(costPerUnit);
    if (parsedCost === null) return NextResponse.json({ error: '単価は0以上の数値で入力してください' }, { status: 400 });

    // ── プラン制限チェック ──
    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { plan: true, isInternal: true } });
    const plan = getEffectivePlan(tenant?.plan, tenant?.isInternal);
    if (plan.ingredients !== Infinity) {
      const count = await prisma.ingredient.count({ where: { storeId: auth.storeId } });
      if (count >= plan.ingredients) {
        return NextResponse.json({
          error: 'TRIAL_LIMIT',
          message: `${plan.name}プランでは食材・調味料は${plan.ingredients}種まで登録できます。`,
          limit: plan.ingredients,
        }, { status: 403 });
      }
    }

    const ingredient = await prisma.ingredient.create({
      data: {
        storeId: auth.storeId,
        name,
        unit,
        costPerUnit: parsedCost,
        type: type || 'food',
        category: category || null,
        sortOrder: sortOrder != null ? parseInt(sortOrder) : null,
        priceSource: parsedCost > 0 ? 'manual' : 'unset',
      },
    });
    return NextResponse.json(ingredient, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Failed to create ingredient' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isOwner(auth)) return NextResponse.json({ error: '削除はオーナーのアカウントで行ってください' }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');
    await prisma.ingredient.deleteMany({
      where: { storeId: auth.storeId, ...(type ? { type } : {}) },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: '削除に失敗しました' }, { status: 500 });
  }
}
