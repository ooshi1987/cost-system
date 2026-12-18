import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from '@/lib/auth';
import { getDeliveryDocumentDate, readReceiptMetadata } from '@/lib/deliveryAmounts';
import { DEFAULT_PURCHASE_TAX_RATE, isTaxRate, netUnitCost, resolveLineIncludesTax } from '@/lib/tax';
import { prisma } from '@/lib/prisma';
import { lockStoreForWrite } from '@/lib/storeWriteLock';
import { syncDeliveryExpense } from '@/lib/deliveryExpense';

// 納品明細の更新と、条件を満たす場合の食材単価更新を一括で確定する。
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(request);
  if (!auth?.storeId) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
  const storeId = auth.storeId;
  const { id } = await params;
  try {
    const body = await request.json();
    const { quantity, totalPrice, expectedQuantity, expectedTotalPrice, taxRate: rawTaxRate, priceIncludesTax: rawIncludesTax } = body;
    if (![quantity, totalPrice, expectedQuantity, expectedTotalPrice].every((value) => typeof value === 'number' && Number.isFinite(value)) ||
        quantity <= 0 || totalPrice < 0 || expectedQuantity <= 0 || expectedTotalPrice < 0 || !Number.isFinite(totalPrice / quantity) ||
        (rawTaxRate !== undefined && !isTaxRate(rawTaxRate)) ||
        (rawIncludesTax !== undefined && typeof rawIncludesTax !== 'boolean')) {
      return NextResponse.json({ error: '数量・金額・税率を確認し、画面を再読み込みしてください' }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockStoreForWrite(tx, storeId);
      const current = await tx.deliveryItem.findFirst({
        where: { id, deliverySlip: { storeId }, ingredient: { storeId } },
        include: { ingredient: true, deliverySlip: { select: { id: true, createdAt: true, ocrRawData: true } } },
      });
      if (!current) return { kind: 'missing' as const };
      // 税率・税込区分: 指定があればそれ、なければ保存済みの値。記録前の過去分は伝票の税区分と 8% で補う。
      const basis = readReceiptMetadata(current.deliverySlip.ocrRawData)?.taxBasis ?? null;
      const taxRate = isTaxRate(rawTaxRate) ? rawTaxRate : isTaxRate(current.taxRate) ? current.taxRate : DEFAULT_PURCHASE_TAX_RATE;
      // 税込・税抜の区分を明細ごとに変えられるのは混在伝票だけ（それ以外は伝票の税区分で決まる）
      if (rawIncludesTax !== undefined && basis !== 'mixed') return { kind: 'basis-fixed' as const };
      const priceIncludesTax = basis === 'mixed'
        ? (typeof rawIncludesTax === 'boolean' ? rawIncludesTax : current.priceIncludesTax)
        : (current.priceIncludesTax ?? resolveLineIncludesTax(basis));
      const changed = await tx.deliveryItem.updateMany({
        where: { id, quantity: expectedQuantity, totalPrice: expectedTotalPrice, deliverySlip: { storeId }, ingredient: { storeId } },
        data: { quantity, totalPrice, taxRate, priceIncludesTax },
      });
      if (changed.count !== 1) return { kind: 'conflict' as const };
      await syncDeliveryExpense(tx, storeId, current.deliverySlip.id);

      const candidates = await tx.deliveryItem.findMany({
        where: { ingredientId: current.ingredientId, deliverySlip: { storeId } },
        select: { id: true, deliverySlip: { select: { id: true, createdAt: true, ocrRawData: true } } },
      });
      candidates.sort((a, b) => getDeliveryDocumentDate(b.deliverySlip).localeCompare(getDeliveryDocumentDate(a.deliverySlip)) ||
        b.deliverySlip.createdAt.getTime() - a.deliverySlip.createdAt.getTime());
      const latest = candidates[0];
      const latestDate = latest ? getDeliveryDocumentDate(latest.deliverySlip) : null;
      // 同じ日付の別伝票は時刻が分からないため、登録順で新旧を決めない。
      const tied = candidates.filter((item) => getDeliveryDocumentDate(item.deliverySlip) === latestDate);
      const netCost = netUnitCost({ totalPrice, quantity, taxRate, priceIncludesTax });
      const canUpdatePrice = netCost !== null && totalPrice > 0 && current.ingredient.priceSource === 'delivery' && tied.length === 1 && latest?.id === id;
      const updated = canUpdatePrice ? await tx.ingredient.updateMany({
        where: { id: current.ingredientId, storeId, priceSource: 'delivery', lastUpdated: current.ingredient.lastUpdated },
        data: { costPerUnit: netCost },
      }) : { count: 0 };
      return { kind: 'saved' as const, priceUpdated: updated.count === 1 };
    }, { maxWait: 15000, timeout: 30000 });
    if (result.kind === 'missing') return NextResponse.json({ error: '該当する納品明細が見つかりません' }, { status: 404 });
    if (result.kind === 'basis-fixed') return NextResponse.json({ error: 'この伝票は税込・税抜が伝票全体で決まっています。税区分は伝票の修正で変えてください。' }, { status: 400 });
    if (result.kind === 'conflict') return NextResponse.json({ error: '別の画面で明細が変更されました。再読み込みして確認してください。' }, { status: 409 });
    return NextResponse.json({ success: true, priceUpdated: result.priceUpdated });
  } catch (error) {
    console.error('Error updating delivery item:', error);
    return NextResponse.json({ error: '更新に失敗しました' }, { status: 500 });
  }
}
