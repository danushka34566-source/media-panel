import {redirect} from 'next/navigation';
import {localApprover} from '@/integrations/authorization/http';
import {readProjectApprovals} from '@/integrations/authorization/consent';
import ConnectedApplicationsList from '@/integrations/applications/ConnectedApplicationsList';
import {UploadError} from '@/access/uploads/jobs';

export default async function ConnectedApplications(){
  const user=await localApprover().catch((error:unknown)=>{if(error instanceof UploadError&&error.code==='verification_required')return null;throw error;});
  if(!user)redirect('/sign-in?callbackUrl='+encodeURIComponent('/integrations'));
  const approvals=await readProjectApprovals(user.id);
  return <section className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-5 py-8">
    <header className="flex flex-col gap-2"><h1 className="text-2xl font-semibold">Connected applications</h1><p className="text-sm text-muted-foreground">Manage application consent for your panel account. Consent remains until revoked; each API request still checks current account and Dashboard permissions.</p></header>
    <ConnectedApplicationsList owner={user.email} applications={approvals.map(value=>({requestId:value.id,clientId:value.clientId,name:value.clientName,grantId:value.grantId,scopes:value.scopes,status:value.status,canApprove:value.canApprove,dashboardOrigin:value.dashboard,installationId:value.installationId}))}/>
  </section>;
}
