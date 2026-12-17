import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth, isOwner } from '@/lib/auth';
import { parseNonNegative } from '@/lib/inputNumbers';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const { name, unit, costPerUnit, category } = await request.json();
    if (!name || !unit || costPerUnit === undefined) {
      return NextResponse.json({ error: '食材名・単位・単価は必須です' }, { status: 400 });
    }

    // storeId所有チェック
    const existing = await prisma.ingredient.findFirst({ where: { id, storeId: auth.storeId } });
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const parsedCost = parseNonNegative(costPerUnit);
    if (parsedCost === null) return NextResponse.json({ error: '単価は0以上の数値で入力してください' }, { status: 400 });
    const ingredient = await prisma.ingredient.update({
      where: { id },
      data: { name, unit, costPerUnit: parsedCost, category: category || null, priceSource: parsedCost > 0 ? 'manual' : 'unset' },
    });
    return NextResponse.json(ingredient);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: '更新に失敗しました' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isOwner(auth)) return NextResponse.json({ error: '削除はオーナーのアカウントで行ってください' }, { status: 403 });

    const { id } = await params;
    const existing = await prisma.ingredient.findFirst({ where: { id, storeId: auth.storeId } });
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    await prisma.ingredient.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: '削除に失敗しました' }, { status: 500 });
  }
}
