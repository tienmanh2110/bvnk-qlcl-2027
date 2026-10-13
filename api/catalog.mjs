import { sql } from '../lib/db.mjs';
import {ok,method,failure} from '../lib/http.mjs';
import {requireUser,canAccess} from '../lib/auth.mjs';
export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 try {
  const u=await requireUser(req,res);if(!u)return;
  const departments=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE ORDER BY id');
  const accessible=departments.filter(d=>canAccess(u,d.id));
  const indicators=await sql(`SELECT i.id,i.code,i.title,i.period_type,i.owner_department_id,i.quarter_rollup,d.code AS department_code,d.name AS department_name
  FROM indicators i JOIN departments d ON d.id=i.owner_department_id WHERE i.is_active=TRUE AND d.is_active=TRUE ORDER BY i.code`);
  const allowedIndicators=indicators.filter(i=>canAccess(u,i.owner_department_id));
  const ids=allowedIndicators.map(x=>x.id);
  const items=ids.length?await sql('SELECT id,indicator_id,label,sort_order FROM indicator_items WHERE indicator_id=ANY($1::bigint[]) ORDER BY indicator_id,sort_order',[ids]):[];
  const fields=ids.length?await sql('SELECT id,indicator_id,field_key,label,data_type,value_source,sort_order FROM indicator_fields WHERE indicator_id=ANY($1::bigint[]) ORDER BY indicator_id,sort_order',[ids]):[];
  return ok(res,{user:u,departments:accessible,indicators:allowedIndicators,items,fields});
 }catch(e){return failure(res,e);}
}
