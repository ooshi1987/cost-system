import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth } from '@/lib/auth';
import { getDeliveryDocumentDate, getDeliveryPurchaseTotal, isDocumentDate } from '@/lib/deliveryAmounts';

export const dynamic = 'force-dynamic';

/** iPhoneアプリの仕入履歴（?month=2026-01，省略時は全期間の新しい順100件） */
export async function GET(request: NextRequest) {
  const auth = await getAuth(request);
  if (!auth?.storeId) return NextResponse.json({ error: 'ログインしてください' }, { status: 401 });
  const month = request.nextUrl.searchParams.get('month');
  if (month !== null && (!/^\d{4}-\d{2}$/.test(month) || !isDocumentDate(`${month}-01`))) {
    return NextResponse.json({ error: '年月を確認してください' }, { status: 400 });
  }
  try {
    const slips = await prisma.deliverySlip.findMany({
      where: { storeId: auth.storeId },
      select: {
        id: true, vendor: true, createdAt: true, photoPath: true, ocrRawData: true,
        deliveryItems: { select: { id: true, quantity: true, unit: true, totalPrice: true, taxRate: true, priceIncludesTax: true, ingredient: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const rows = slips
      .map((slip) => ({
        id: slip.id,
        vendor: slip.vendor,
        documentDate: getDeliveryDocumentDate(slip),
        createdAt: slip.createdAt.toISOString(),
        total: getDeliveryPurchaseTotal(slip),
        hasPhoto: Boolean(slip.photoPath),
        photoPath: slip.photoPath,
        items: slip.deliveryItems.map((item) => ({
          id: item.id,
          name: item.ingredient.name,
          quantity: item.quantity,
          unit: item.unit,
          totalPrice: item.totalPrice,
          taxRate: item.taxRate,
          priceIncludesTax: item.priceIncludesTax,
        })),
      }))
      .filter((row) => month === null || row.documentDate.startsWith(month))
      .sort((a, b) => (a.documentDate === b.documentDate ? b.createdAt.localeCompare(a.createdAt) : b.documentDate.localeCompare(a.documentDate)))
      .slice(0, month === null ? 100 : undefined);
    return NextResponse.json({ slips: rows });
  } catch (error) {
    console.error('mobile delivery history error', error);
    return NextResponse.json({ error: '仕入履歴を読み込めませんでした' }, { status: 500 });
  }
}
