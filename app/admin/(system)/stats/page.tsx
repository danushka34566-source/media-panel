import AdminInfoPage from '@/admin/AdminInfoPage';
import BackendStats from '@/admin/stats/BackendStats';
import { getLatestBackendStatusSnapshot } from '@/admin/stats/backend-status-store';

export default async function AdminStatsPage() {
  const initialStatus = await getLatestBackendStatusSnapshot();
  return <AdminInfoPage>
    <h1 className="mb-5 text-xl font-medium">Stats</h1>
    <BackendStats initialStatus={initialStatus} />
  </AdminInfoPage>;
}
