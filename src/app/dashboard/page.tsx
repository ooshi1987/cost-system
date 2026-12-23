import { redirect } from 'next/navigation';
import { getServerAuth } from '@/lib/auth';
import { getDashboardData } from '@/lib/dashboardData';
import DashboardClient from './DashboardClient';

export default async function DashboardPage() {
  const auth = await getServerAuth();
  if (!auth?.storeId) redirect('/login');

  const data = await getDashboardData(auth.storeId);
  const { dateLabel } = data;

  return (
    <DashboardClient
      storeName={data.storeName}
      today={{ dateLabel, hasSales: data.todayHasSales, slipCount: data.todaySlipCount }}
      owner={{
        dateLabel,
        monthlySales: data.monthlySales,
        monthlyExpense: data.monthlyExpense,
        monthlyPurchase: data.monthlyPurchase,
        reviewCount: data.reviewCount,
        receiptDifferences: data.receiptDifferences,
        dailyRecords: data.dailyRecords,
      }}
    />
  );
}
