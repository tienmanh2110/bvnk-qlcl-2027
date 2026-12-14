import bcrypt from 'bcryptjs';
import {randomBytes} from 'node:crypto';
import {db,sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {requireUser,requireAdmin} from '../lib/auth.mjs';
import {contactPatch,maskedPhone} from '../lib/recovery.mjs';
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try{
  const actor=await requireUser(req,res);if(!actor)return;requireAdmin(actor);
  if(req.method==='GET'){
   const users=await sql(`SELECT u.id,u.username,u.full_name,u.role,u.is_active,u.must_change_password,
     u.phone_number,u.cccd_last4_hmac IS NOT NULL AS has_cccd,
     EXISTS(SELECT 1 FROM password_recovery_requests p WHERE p.user_id=u.id AND p.status='PENDING') AS recovery_pending,
     d.code AS department_code,d.name AS department_name,d.is_active AS department_active,e.is_active AS employee_active,e.id AS employee_id,e.employee_code
     FROM app_users u LEFT JOIN departments d ON d.id=u.department_id
     LEFT JOIN employees e ON e.user_id=u.id ORDER BY u.id DESC`);
   return ok(res,{users:users.map(u=>({...u,phone_number:undefined,phone_masked:maskedPhone(u.phone_number)}))});
  }
  if(rejectCrossOrigin(req,res))return;
  const b=dataBody(req),action=String(b.action||'');
  if(!['create','set_status','reset_password','update_contact'].includes(action))throw err('Hành động không hợp lệ');
  const client=await db().connect();
  try{
   await client.query('BEGIN');
   let user,temporary_password,event;
   if(action==='create'){
    const username=String(b.username||'').trim().toLowerCase();
    const full_name=String(b.full_name||'').trim();
    const role=String(b.role||'department');
    if(!/^[a-z0-9._-]{3,40}$/.test(username)||!full_name||full_name.length>120)throw err('Tên đăng nhập hoặc họ tên không hợp lệ');
    if(!['department','qlcl_manager'].includes(role))throw err('Vai trò không hợp lệ');
    let depId=null;
    if(role==='department'){
     const dep=(await client.query('SELECT id FROM departments WHERE code=$1 AND is_active=TRUE FOR UPDATE',[String(b.department_code||'')])).rows[0];
     if(!dep)throw err('Chọn khoa/phòng đang hoạt động');depId=dep.id;
    }
    temporary_password=randomBytes(21).toString('base64url');
    const contact=contactPatch(b);
    const hash=await bcrypt.hash(temporary_password,12);
    user=(await client.query(`INSERT INTO app_users(username,full_name,password_hash,role,department_id,must_change_password,phone_number,cccd_last4_hmac)
      VALUES($1,$2,$3,$4,$5,TRUE,$6,$7) RETURNING id,username`,[username,full_name,hash,role,depId,contact.phone_number,contact.cccd_last4_hmac])).rows[0];
    event='CREATE_USER';
   }else{
    const id=Number(b.id);if(!Number.isSafeInteger(id)||id<1)throw err('ID tài khoản không hợp lệ');
    user=(await client.query(`SELECT u.id,u.role,u.username,u.department_id,u.is_active,u.phone_number,u.cccd_last4_hmac,e.is_active AS employee_active
      FROM app_users u LEFT JOIN employees e ON e.user_id=u.id WHERE u.id=$1 FOR UPDATE OF u`,[id])).rows[0];
    if(!user)throw err('Không tìm thấy tài khoản',404);
    if(action==='update_contact'){
      const contact=contactPatch(b,user);
      await client.query('UPDATE app_users SET phone_number=$1,cccd_last4_hmac=$2 WHERE id=$3',[contact.phone_number,contact.cccd_last4_hmac,user.id]);
      event='UPDATE_RECOVERY_CONTACT';
    }else if(action==='set_status'){
      if(user.role==='admin'||String(user.id)===String(actor.id))throw err('Không được khóa/kích hoạt tài khoản quản trị bằng chức năng này',403);
      if(typeof b.is_active!=='boolean')throw err('Trạng thái không hợp lệ');
      if(b.is_active){
        const dept=(await client.query('SELECT is_active FROM departments WHERE id=$1 FOR UPDATE',[user.department_id])).rows[0];
        if(user.department_id&&!dept?.is_active)throw err('Khoa/phòng đã khóa, không thể kích hoạt tài khoản',409);
        if(user.employee_active===false)throw err('Nhân viên đã ngừng hoạt động. Hãy kích hoạt nhân viên trước.',409);
      }
      await client.query('UPDATE app_users SET is_active=$1,session_version=session_version+1 WHERE id=$2',[b.is_active,id]);
      event=b.is_active?'ACTIVATE_USER':'DISABLE_USER';
    }else{
      if(user.role==='admin'||String(user.id)===String(actor.id))throw err('Không hỗ trợ cấp lại mật khẩu Admin tại mục này để tránh khóa tài khoản quản trị',403);
      temporary_password=randomBytes(21).toString('base64url');
      const hash=await bcrypt.hash(temporary_password,12);
      await client.query(`UPDATE app_users SET password_hash=$1,must_change_password=TRUE,
         session_version=session_version+1 WHERE id=$2`,[hash,id]);
      await client.query(`UPDATE password_recovery_requests SET status='RESOLVED',resolved_at=now()
        WHERE user_id=$1 AND status='PENDING'`,[id]);
      event='RESET_PASSWORD';
    }
   }
   await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata)
      VALUES($1,$2,'app_user',$3,$4::jsonb)`,[actor.id,event,String(user.id),JSON.stringify({username:user.username})]);
   await client.query('COMMIT');
   return ok(res,{message:'Thao tác thành công',user:{id:user.id,username:user.username}, ...(temporary_password?{temporary_password,username:user.username}: {})});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }catch(e){return failure(res,e);}
}
