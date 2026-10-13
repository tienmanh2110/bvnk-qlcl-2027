import bcrypt from 'bcryptjs';
import {sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {currentUser,makeSession,setSession,clearSession} from '../lib/auth.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  try{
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
