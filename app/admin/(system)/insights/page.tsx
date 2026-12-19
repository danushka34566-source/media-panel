import AdminAppInsights from '@/admin/insights/AdminAppInsights';
import AdminInfoPage from '@/admin/AdminInfoPage';
import ClearCacheButton from '@/admin/ClearCacheButton';

export default async function AdminInsightsPage() {
  return <AdminInfoPage>
    <div className="mb-5 flex items-center justify-between gap-3">
      <h1 className="text-xl font-medium">Insights</h1>
      <ClearCacheButton />
    </div>
    <AdminAppInsights />
  </AdminInfoPage>;
}
