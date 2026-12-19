import AdminInfoNav from '@/admin/AdminInfoNav';
import AppGrid from '@/components/AppGrid';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return <div className="space-y-5">
    <AppGrid contentMain={<AdminInfoNav />} />
    {children}
  </div>;
}
