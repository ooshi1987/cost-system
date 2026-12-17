import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuth, TRIAL_LIMITS, isPaidPlan } from '@/lib/auth';
import { averageCostRate, hasComputableCost, menuProfit } from '@/lib/menuCost';
import { getDeliveryPurchaseTotal, getDeliveryDocumentDate, getJapanMonthWindows } from '@/lib/deliveryAmounts';

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuth(request);
    if (!auth?.storeId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const storeId = auth.storeId;

    const now = new Date();
    const currentMonth = getJapanMonthWindows(now, 1)[0];
    const monthStart = currentMonth.start;

    const [ingredientGroups, menuItemCount, menuItemsWithRecipes, tenant, deliverySlips, unprocessedSlips, salesAgg, expenseAgg, reviewCount] = await Promise.all([
      prisma.ingredient.groupBy({ by: ['type'], where: { storeId }, _count: { id: true } }),
      prisma.menuItem.count({ where: { storeId } }),
      prisma.menuItem.findMany({ where: { storeId }, include: { recipeItems: { include: { ingredient: true } } } }),
      prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { subscriptionStatus: true } }),
      prisma.deliverySlip.findMany({
        where: { storeId },
        select: { createdAt: true, ocrRawData: true, deliveryItems: { select: { totalPrice: true } } },
      }),
      prisma.deliverySlip.count({ where: { storeId, processedAt: null } }),
      prisma.transaction.aggregate({ where: { storeId, type: 'sale', date: { gte: monthStart } }, _sum: { amount: true } }),
      prisma.transaction.aggregate({ where: { storeId, type: 'expense', date: { gte: monthStart } }, _sum: { amount: true } }),
      prisma.transaction.count({ where: { storeId, needsReview: true } }),
    ]);

    const foodCount = ingredientGroups.find((g) => g.type === 'food')?._count.id ?? 0;
    const seasoningCount = ingredientGroups.find((g) => g.type === 'seasoning')?._count.id ?? 0;

    const itemsWithCost = menuItemsWithRecipes.filter(hasComputableCost);
    const avgCostRate = averageCostRate(itemsWithCost);
    const topCostItems = itemsWithCost
      .map((item) => ({ name: item.name, costRate: menuProfit(item).costRate ?? 0 }))
      .sort((a, b) => b.costRate - a.costRate)
      .slice(0, 5);

    const recipeCount = menuItemsWithRecipes.filter((item) => item.recipeItems.length > 0).length;
    const monthlyPurchaseTotal = deliverySlips
      .filter((slip) => getDeliveryDocumentDate(slip).slice(0, 7) === currentMonth.key)
      .reduce((sum, slip) => sum + getDeliveryPurchaseTotal(slip), 0);

    const isPaid = isPaidPlan(tenant?.subscriptionStatus);
    return NextResponse.json({
      foodCount,
      seasoningCount,
      menuItemCount,
      avgCostRate,
      recipeCount,
      monthlyPurchaseTotal,
      unprocessedSlips,
      topCostItems,
      monthSalesTotal: salesAgg._sum.amount ?? 0,
      monthExpenseTotal: expenseAgg._sum.amount ?? 0,
      reviewCount,
      trial: {
        isPaid,
        menuLimit: TRIAL_LIMITS.menuItems,
        ingredientLimit: TRIAL_LIMITS.ingredients,
        menuUsage: menuItemCount,
        ingredientUsage: foodCount + seasoningCount,
      },
    });
  } catch (error) {
    console.error('Stats error:', error);
    return NextResponse.json({ error: 'Failed to fetch stats' }, { status: 500 });
  }
}
