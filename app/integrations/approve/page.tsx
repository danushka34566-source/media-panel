import Link from 'next/link';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {localApprover} from '@/integrations/authorization/http';
import {readProjectApproval} from '@/integrations/authorization/consent';
import ConnectedApplicationsList from '@/integrations/applications/ConnectedApplicationsList';
import {UploadError} from '@/access/uploads/jobs';

export default async function ApproveProject({searchParams}:{searchParams:Promise<{request?:string}>}){
  const input=z.uuid().safeParse((await searchParams).request);
  if(!input.success)return <p>Invalid project approval.</p>;
  const user=await localApprover().catch((error:unknown)=>{if(error instanceof UploadError&&error.code==='verification_required')return null;throw error;});
  if(!user)redirect('/sign-in?callbackUrl='+encodeURIComponent('/integrations/approve?request='+input.data));
  const approval=await readProjectApproval(input.data,user.id);
  return <section className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8">
    <Link href="/integrations" className="text-sm underline">Connected applications</Link>
    <h1 className="text-2xl font-semibold">{approval?.status==='connected'?'Project connected':'Application access'}</h1>
    {approval?<><p className="text-sm text-muted-foreground">{approval.status==='connected'?'Access is approved. Return to the application to continue. Signing in again does not remove this consent.':'Review the requested permissions for this exact application and panel account.'}</p><ConnectedApplicationsList owner={user.email} applications={[{requestId:approval.id,clientId:approval.clientId,name:approval.clientName,grantId:approval.grantId,scopes:approval.scopes,status:approval.status,canApprove:approval.canApprove,dashboardOrigin:approval.dashboard,installationId:approval.installationId}]}/></>:<p>This request is unavailable or belongs to another panel account or installation. Request access again from the application.</p>}
  </section>;
}
