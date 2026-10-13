import {db,sql} from '../lib/db.mjs';
import {requireUser,requireAdmin} from '../lib/auth.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
const codeValid=v=>/^[A-Z0-9_]{2,30}$/.test(v);
const deptInfo=`SELECT d.id,d.code,d.name,d.is_active,
  (SELECT COUNT(*)::int FROM employees e WHERE e.department_id=d.id) AS employee_count,
  (SELECT COUNT(*)::int FROM app_users u WHERE u.department_id=d.id) AS account_count,
  (SELECT COUNT(*)::int FROM indicators i WHERE i.owner_department_id=d.id) AS indicator_count,
  (SELECT COUNT(*)::int FROM reports r WHERE r.owner_department_id=d.id) AS report_count
  FROM departments d`;
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  try{
    const actor=await requireUser(req,res);if(!actor)return;requireAdmin(actor);
    if(req.method==='GET')return ok(res,{departments:await sql(`${deptInfo} ORDER BY d.id`)});
    if(rejectCrossOrigin(req,res))return;
    const body=dataBody(req),action=String(body.action||'');
    if(!['create','update','set_status'].includes(action))throw err('Hành động không hợp lệ');
    const client=await db().connect();
    try{
      await client.query('BEGIN');
      let updated, event;
      if(action==='create'){
        const code=String(body.code||'').trim().toUpperCase(),name=String(body.name||'').trim();
        if(!codeValid(code)||!name||name.length>150)throw err('Mã khoa/phòng (2–30 chữ in hoa, số, _) hoặc tên không hợp lệ');
        updated=(await client.query('INSERT INTO departments(code,name) VALUES($1,$2) RETURNING id,code,name,is_active',[code,name])).rows[0];event='CREATE_DEPARTMENT';
      }else{
        const id=Number(body.id);
        if(!Number.isSafeInteger(id)||id<1)throw err('ID khoa/phòng không hợp lệ');
        const q=await client.query('SELECT id,name,is_active FROM departments WHERE id=$1 FOR UPDATE',[id]);
        if(!q.rows[0])throw err('Không tìm thấy khoa/phòng',404);
        if(action==='update'){
          const name=String(body.name||'').trim();if(!name||name.length>150)throw err('Tên khoa/phòng không hợp lệ');
          updated=(await client.query('UPDATE departments SET name=$1 WHERE id=$2 RETURNING id,code,name,is_active',[name,id])).rows[0];event='UPDATE_DEPARTMENT';
        }else{
          if(typeof body.is_active!=='boolean')throw err('Trạng thái không hợp lệ');
          updated=(await client.query('UPDATE departments SET is_active=$1 WHERE id=$2 RETURNING id,code,name,is_active',[body.is_active,id])).rows[0];event=body.is_active?'ACTIVATE_DEPARTMENT':'DISABLE_DEPARTMENT';
        }
      }
      await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata) VALUES($1,$2,'department',$3,$4::jsonb)`,[actor.id,event,String(updated.id),JSON.stringify(updated)]);
      await client.query('COMMIT');
      return ok(res,{message:'Đã cập nhật khoa/phòng. Dữ liệu lịch sử được giữ nguyên.',department:updated});
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }catch(e){return failure(res,e);}
}
