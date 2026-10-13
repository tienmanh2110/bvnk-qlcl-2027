import {sql} from '../lib/db.mjs';
import {ok,method,numericInt,failure} from '../lib/http.mjs';
import {requireUser,canAccess} from '../lib/auth.mjs';
export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 try {
  const user=await requireUser(req,res);if(!user)return;
  const year=numericInt(req.query.year||2027,2020,2100,'Năm');
  const month=numericInt(req.query.month||1,1,12,'Tháng');
  const rows=await sql(`SELECT d.id,d.code,d.name,
  (SELECT COUNT(*)::int FROM indicator_items ii JOIN indicators i ON i.id=ii.indicator_id
   JOIN indicator_fields f ON f.indicator_id=i.id WHERE i.owner_department_id=d.id AND i.is_active AND i.period_type='MONTH') AS expected,
  COALESCE((SELECT COUNT(*)::int FROM report_values rv JOIN reports r ON r.id=rv.report_id
  WHERE r.owner_department_id=d.id AND r.report_year=$1 AND r.period_no=$2 AND r.period_type='MONTH'),0) AS entered,
  COALESCE((SELECT r.status FROM reports r WHERE r.owner_department_id=d.id AND r.report_year=$1 AND r.period_no=$2 AND r.period_type='MONTH'),'NOT_STARTED') AS status
  FROM departments d WHERE d.is_active=TRUE ORDER BY d.id`,[year,month]);
  return ok(res,{year,month,departments:rows.filter(x=>canAccess(user,x.id))});
 }catch(e){return failure(res,e);}
}
