import { query } from '@/platforms/postgres';
import type { ProjectUser } from '@/integrations/authorization/http';

export async function projectEvent(user:ProjectUser,assetId:string,kind:string,data:unknown,requestId:string){
  await query(`INSERT INTO nileframe_project_events(client_id,asset_id,kind,data,request_id) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(client_id,asset_id,request_id) DO NOTHING`,[user.clientId,assetId,kind,JSON.stringify(data),requestId]);
}
