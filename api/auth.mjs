import bcrypt from 'bcryptjs';
import {db,sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {currentUser,makeSession,setSession,clearSession} from '../lib/auth.mjs';
import {contactPatch,maskedPhone} from '../lib/recovery.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));

// Gộp API hồ sơ cá nhân vào auth để giảm số lượng Serverless Functions.
// /api/profile được ánh xạ qua rewrite trong vercel.json tới /api/auth?mode=profile.
async function handleProfile(req,res){
  const user=await currentUser(req);
  if(!user)return ok(res,{error:'Vui lòng đăng nhập'},401);
  if(req.method==='GET'){
    const r=(await sql('SELECT phone_number,cccd_last4_hmac IS NOT NULL AS has_cccd FROM app_users WHERE id=$1',[user.id]))[0];
    return ok(res,{phone_number:r?.phone_number||'',phone_masked:maskedPhone(r?.phone_number),has_cccd:r?.has_cccd||false});
  }
  if(rejectCrossOrigin(req,res))return;
  const body=dataBody(req);
  if(!['change_password','update_recovery_contact'].includes(body.action))throw err('Hành động không hợp lệ');
  const client=await db().connect();
  try{
    await client.query('BEGIN');
    const row=(await client.query('SELECT password_hash,phone_number,cccd_last4_hmac,session_version FROM app_users WHERE id=$1 AND is_active=TRUE FOR UPDATE',[user.id])).rows[0];
    if(!row||!await bcrypt.compare(String(body.current_password||''),row.password_hash))throw err('Mật khẩu hiện tại không đúng',403);
    let result;
    if(body.action==='update_recovery_contact'){
      const c=contactPatch(body,row);
      await client.query('UPDATE app_users SET phone_number=$1,cccd_last4_hmac=$2 WHERE id=$3',[c.phone_number,c.cccd_last4_hmac,user.id]);
      result={message:'Đã cập nhật thông tin khôi phục tài khoản',phone_number:c.phone_number||'',has_cccd:!!c.cccd_last4_hmac};
    }else{
      const newPwd=String(body.new_password||''),oldPwd=String(body.current_password||'');
      if(newPwd.length<12||newPwd.length>128||newPwd===oldPwd)throw err('Mật khẩu mới phải khác mật khẩu cũ và dài từ 12 đến 128 ký tự');
      const hash=await bcrypt.hash(newPwd,12);
      const changed=(await client.query(`UPDATE app_users SET password_hash=$1,must_change_password=FALSE,
        session_version=session_version+1 WHERE id=$2 RETURNING session_version`,[hash,user.id])).rows[0];
      result={message:'Đã đổi mật khẩu thành công',user:{...user,must_change_password:false,session_version:changed.session_version}};
      setSession(res,makeSession(user.id,changed.session_version));
    }
    await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id) VALUES($1,$2,'app_user',$3)`,[user.id,body.action==='change_password'?'CHANGE_PASSWORD':'UPDATE_RECOVERY_CONTACT',String(user.id)]);
    await client.query('COMMIT');
    return ok(res,result);
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  try{
    if(String(req.query?.mode||'')==='profile')return await handleProfile(req,res);
    if(req.method==='GET'){return ok(res,{user:await currentUser(req)});}
    if(rejectCrossOrigin(req,res))return;
    const b=dataBody(req);
    if(b.action==='logout'){clearSession(res);return ok(res,{message:'Đã đăng xuất'});}
    if(b.action!=='login')throw err('Hành động không hợp lệ');
    const username=String(b.username||'').trim().toLowerCase(),password=String(b.password||'');
    if(username.length>80||password.length>128)throw err('Thông tin đăng nhập không hợp lệ',401);
    const records=await sql(`SELECT u.id,u.password_hash,u.is_active,u.session_version,
      (u.department_id IS NULL OR d.is_active=TRUE) AS department_active,
      (e.id IS NULL OR e.is_active=TRUE) AS employee_active
      FROM app_users u LEFT JOIN departments d ON d.id=u.department_id
      LEFT JOIN employees e ON e.user_id=u.id
      WHERE u.username=$1`,[username]);
    const row=records[0];
    const fallback='$2b$12$U22pvNeDsJ.LrOFS9n6Zne1.lbdCTNszozKBVwK1qI8px5iXY6GK6';
    const match=await bcrypt.compare(password,row?.password_hash||fallback);
    if(!row||!row.is_active||!match){await pause(350);throw err('Sai tài khoản hoặc mật khẩu',401);}
    if(!row.department_active||!row.employee_active){await pause(350);throw err('Khoa/phòng hoặc nhân viên đã ngừng hoạt động. Liên hệ Admin.',403);}
    const u=(await sql(`SELECT u.id,u.username,u.full_name,u.role,u.department_id,u.must_change_password,u.session_version,
       d.code AS department_code,d.name AS department_name
       FROM app_users u LEFT JOIN departments d ON d.id=u.department_id WHERE u.id=$1`,[row.id]))[0];
    setSession(res,makeSession(row.id,row.session_version));
    return ok(res,{user:u});
  }catch(e){return failure(res,e);}
}
