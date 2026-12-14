import {sql} from '../lib/db.mjs';
import {ok,method,numericInt,failure,err,dataBody} from '../lib/http.mjs';
import {requireUser,limitDepartment} from '../lib/auth.mjs';
import {runAnnualAssessment} from '../lib/groq-assessment.mjs';

export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try {
  const user=await requireUser(req,res);if(!user)return;
  if(req.method==='POST'){
   const body=dataBody(req);
   const action=String(body.action||'').trim();
   if(action==='ai-assessment')return await runAnnualAssessment(body,user,res);
   if(action==='word-export'){const {exportAnnualWord}=await import('../lib/annual-word.mjs');return await exportAnnualWord(body,user,res);}
   throw err('Chức năng của API tổng hợp năm không hợp lệ');
  }
  const year=numericInt(req.query.year||2027,2020,2100,'Năm');
  const departments=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE');
  const dept=limitDepartment(user,String(req.query.department_code||user.department_code||''),departments);
  const records=await sql(`SELECT rv.indicator_id,rv.item_id,rv.field_id,r.period_type,r.period_no,
     rv.value_number,rv.value_text
   FROM report_values rv JOIN reports r ON r.id=rv.report_id
   WHERE r.owner_department_id=$1 AND r.report_year=$2 ORDER BY rv.indicator_id,rv.item_id,rv.field_id,r.period_no`,[dept.id,year]);
  const targets=await sql(`SELECT item.indicator_id,t.item_id,t.field_id,t.comparison,t.target_min,t.target_max,t.note
     FROM indicator_field_targets t
     JOIN indicator_items item ON item.id=t.item_id
     JOIN indicator_fields f ON f.id=t.field_id AND f.indicator_id=item.indicator_id
     JOIN indicators i ON i.id=item.indicator_id
     WHERE i.owner_department_id=$1 AND t.report_year=$2 AND f.data_type='NUMBER'
     ORDER BY item.indicator_id,item.id,f.id`,[dept.id,year]);
  const statuses=await sql('SELECT period_type,period_no,status,updated_at FROM reports WHERE owner_department_id=$1 AND report_year=$2',[dept.id,year]);
  return ok(res,{year,department:dept,values:records,targets,statuses});
 }catch(e){return failure(res,e);}
}
