import type { Prisma } from '@prisma/client';
import { getDeliveryDocumentDate, readReceiptMetadata } from './deliveryAmounts';
import { netUnitCost, resolveLineIncludesTax } from './tax';

/**
 * 伝票の税区分を直したあと、その伝票が「最新の仕入」になっている食材の単価（税抜）を引き直す。
 * 明細修正（PUT /api/delivery-slips/items/[id]）と同じ条件: 仕入連動の食材・同じ日付の別伝票がない・金額が0より大きい。
 * 同じトランザクション内で呼ぶ。更新した食材名を返す。
 */
export async function refreshPricesFromSlip(tx: Prisma.TransactionClient, storeId: string, slipId: string): Promise<string[]> {
  const items = await tx.deliveryItem.findMany({
    where: { deliverySlipId: slipId, deliverySlip: { storeId } },
    include: { ingredient: true, deliverySlip: { select: { id: true, createdAt: true, ocrRawData: true } } },
  });
  const updatedNames: string[] = [];
  for (const item of items) {
    if (item.ingredient.priceSource !== 'delivery' || !(item.totalPrice > 0)) continue;
    const candidates = await tx.deliveryItem.findMany({
      where: { ingredientId: item.ingredientId, deliverySlip: { storeId } },
      select: { id: true, deliverySlip: { select: { createdAt: true, ocrRawData: true } } },
    });
    candidates.sort((a, b) => getDeliveryDocumentDate(b.deliverySlip).localeCompare(getDeliveryDocumentDate(a.deliverySlip)) ||
      b.deliverySlip.createdAt.getTime() - a.deliverySlip.createdAt.getTime());
    const latest = candidates[0];
    const latestDate = latest ? getDeliveryDocumentDate(latest.deliverySlip) : null;
    const tied = candidates.filter((c) => getDeliveryDocumentDate(c.deliverySlip) === latestDate);
    if (latest?.id !== item.id || tied.length !== 1) continue;
    const basis = readReceiptMetadata(item.deliverySlip.ocrRawData)?.taxBasis ?? null;
    const netCost = netUnitCost({
      totalPrice: item.totalPrice,
      quantity: item.quantity,
      taxRate: item.taxRate,
      priceIncludesTax: item.priceIncludesTax ?? resolveLineIncludesTax(basis),
    });
    if (netCost === null) continue;
    const updated = await tx.ingredient.updateMany({
      where: { id: item.ingredientId, storeId, priceSource: 'delivery', lastUpdated: item.ingredient.lastUpdated },
      data: { costPerUnit: netCost },
    });
    if (updated.count === 1) updatedNames.push(item.ingredient.name);
  }
  return updatedNames;
}
