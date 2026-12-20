import { integrationRequest } from '@/integrations/api';
type Context={params:Promise<{path?:string[]}>};
const handle=async(request:Request,context:Context)=>integrationRequest(request,(await context.params).path??[]);
export {handle as GET,handle as POST,handle as PATCH,handle as DELETE};
