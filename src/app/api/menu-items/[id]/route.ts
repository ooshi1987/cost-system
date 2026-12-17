import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth, isOwner } from '@/lib/auth';
import { parsePositive } from '@/lib/inputNumbers';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const { name, sellingPrice, category } = await request.json();
    if (!name || !sellingPrice) return NextResponse.json({ error: '商品名と価格は必須です' }, { status: 400 });
    const parsedPrice = parsePositive(sellingPrice);
    if (parsedPrice === null) return NextResponse.json({ error: '販売価格は0より大きい数値で入力してください' }, { status: 400 });

    const existing = await prisma.menuItem.findFirst({ where: { id, storeId: auth.storeId } });
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const menuItem = await prisma.menuItem.update({
      where: { id },
      data: { name, sellingPrice: parsedPrice, category: category || null },
      include: { recipeItems: true },
    });
    return NextResponse.json(menuItem);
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
    const existing = await prisma.menuItem.findFirst({ where: { id, storeId: auth.storeId } });
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    await prisma.menuItem.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: '削除に失敗しました' }, { status: 500 });
  }
}
