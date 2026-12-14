import bcrypt from 'bcryptjs';
import {randomBytes} from 'node:crypto';
import {db,sql} from '../lib/db.mjs';
import {requireUser,requireAdmin} from '../lib/auth.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {contactPatch,maskedPhone} from '../lib/recovery.mjs';
const validCode=v=>/^[A-Z0-9._-]{3,30}$/.test(v);
function readFields(b){
 const employee_code=String(b.employee_code||'').trim().toUpperCase();
 const full_name=String(b.full_name||'').trim();
 const job_title=String(b.job_title||'').trim();
 const department_id=Number(b.department_id);
 if(!validCode(employee_code)||!full_name||full_name.length>120||job_title.length>120||!Number.isSafeInteger(department_id)||department_id<1)throw err('Mã nhân viên, họ tên, chức danh hoặc khoa/phòng không hợp lệ');
 return {employee_code,full_name,job_title,department_id};
}
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try{
  const actor=await requireUser(req,res);if(!actor)return;requireAdmin(actor);
  if(req.method==='GET'){
   const employees=await sql(`SELECT e.id,e.employee_code,e.full_name,e.job_title,e.department_id,
     e.user_id,e.is_active,e.created_at,d.code AS department_code,d.name AS department_name,
     u.username,u.role,u.is_active AS account_active,u.must_change_password,
     u.phone_number,u.cccd_last4_hmac IS NOT NULL AS has_cccd
     FROM employees e JOIN departments d ON d.id=e.department_id JOIN app_users u ON u.id=e.user_id ORDER BY e.id DESC`);
   return ok(res,{employees:employees.map(e=>({...e,phone_masked:maskedPhone(e.phone_number)}))});
  }
  if(rejectCrossOrigin(req,res))return;
  const b=dataBody(req),action=String(b.action||'');
  if(!['create','update','set_status'].includes(action))throw err('Hành động không hợp lệ');
  const client=await db().connect();
  try{
   await client.query('BEGIN');
   let employee,event,temp_password;
   if(action==='create'){
    const f=readFields(b);
    const d=await client.query('SELECT id FROM departments WHERE id=$1 AND is_active=TRUE FOR UPDATE',[f.department_id]);
    if(!d.rows[0])throw err('Chỉ có thể tạo nhân viên cho khoa/phòng đang hoạt động',409);
    temp_password=randomBytes(21).toString('base64url');
    const hash=await bcrypt.hash(temp_password,12);
    const username=f.employee_code.toLowerCase();
    const contact=contactPatch(b);
    const user=(await client.query(`INSERT INTO app_users(username,full_name,password_hash,role,department_id,must_change_password,phone_number,cccd_last4_hmac)
       VALUES($1,$2,$3,'department',$4,TRUE,$5,$6) RETURNING id`,[username,f.full_name,hash,f.department_id,contact.phone_number,contact.cccd_last4_hmac])).rows[0];
    employee=(await client.query(`INSERT INTO employees(employee_code,full_name,job_title,department_id,user_id)
       VALUES($1,$2,$3,$4,$5) RETURNING id,employee_code,full_name,user_id`,[f.employee_code,f.full_name,f.job_title||null,f.department_id,user.id])).rows[0];
    event='CREATE_EMPLOYEE';
   }else{
    const id=Number(b.id);if(!Number.isSafeInteger(id)||id<1)throw err('ID nhân viên không hợp lệ');
    const e=(await client.query('SELECT * FROM employees WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!e)throw err('Không tìm thấy nhân viên',404);
    if(action==='update'){
      const f=readFields({...b,employee_code:e.employee_code});
      const d=await client.query('SELECT id FROM departments WHERE id=$1 AND is_active=TRUE FOR UPDATE',[f.department_id]);
      if(!d.rows[0])throw err('Không thể điều chuyển nhân viên tới khoa/phòng ngưng sử dụng',409);
      employee=(await client.query(`UPDATE employees SET full_name=$1,job_title=$2,department_id=$3,updated_at=now()
        WHERE id=$4 RETURNING id,employee_code,full_name,user_id`,[f.full_name,f.job_title||null,f.department_id,id])).rows[0];
      const before=(await client.query('SELECT phone_number,cccd_last4_hmac FROM app_users WHERE id=$1 FOR UPDATE',[e.user_id])).rows[0];
      const contact=contactPatch(b,before);
      await client.query(`UPDATE app_users SET full_name=$1,department_id=$2,phone_number=$4,cccd_last4_hmac=$5,session_version=session_version+1 WHERE id=$3`,[f.full_name,f.department_id,e.user_id,contact.phone_number,contact.cccd_last4_hmac]);
      event='UPDATE_EMPLOYEE';
    }else{
      if(typeof b.is_active!=='boolean')throw err('Trạng thái không hợp lệ');
      if(b.is_active){
        const d=await client.query('SELECT id FROM departments WHERE id=$1 AND is_active=TRUE FOR UPDATE',[e.department_id]);
        if(!d.rows[0])throw err('Không thể kích hoạt nhân viên thuộc khoa/phòng đã khóa',409);
      }
      employee=(await client.query(`UPDATE employees SET is_active=$1,updated_at=now() WHERE id=$2
         RETURNING id,employee_code,full_name,user_id,is_active`,[b.is_active,id])).rows[0];
      await client.query('UPDATE app_users SET is_active=$1,session_version=session_version+1 WHERE id=$2',[b.is_active,e.user_id]);
      event=b.is_active?'ACTIVATE_EMPLOYEE':'DISABLE_EMPLOYEE';
    }
   }
   await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata)
     VALUES($1,$2,'employee',$3,$4::jsonb)`,[actor.id,event,String(employee.id),JSON.stringify({employee_code:employee.employee_code})]);
   await client.query('COMMIT');
   return ok(res,{message:action==='create'?'Đã tạo nhân viên và tài khoản tự động':'Đã cập nhật nhân viên',employee, ...(temp_password?{temporary_password:temp_password,username:employee.employee_code.toLowerCase()}: {})});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }catch(e){return failure(res,e);}
}
