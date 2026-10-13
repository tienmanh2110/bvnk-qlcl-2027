import bcrypt from 'bcryptjs';
import {sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {currentUser,makeSession,setSession,clearSession} from '../lib/auth.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export default async function handler(req,res){
 if(!method(req,res,['GET','POST'])) return;
 try {
  if(req.method==='GET') {const user=await currentUser(req);return user?ok(res,{user}):ok(res,{user:null},401);}
  if(rejectCrossOrigin(req,res)) return;
  const b=dataBody(req);
  if(b.action==='logout'){clearSession(res);return ok(res,{message:'Đã đăng xuất'});}
  if(b.action!=='login') throw err('Hành động không hợp lệ');
  const username=String(b.username||'').trim().toLowerCase();
  const password=String(b.password||'');
  if(username.length>80||password.length>128) throw err('Thông tin đăng nhập không hợp lệ',401);
  const records=await sql('SELECT id,password_hash,is_active FROM app_users WHERE username=$1',[username]);
  const row=records[0];
  // Khi không tồn tại tài khoản vẫn chạy bcrypt nhằm giảm rò rỉ theo thời gian phản hồi.
  const fallback='$2b$12$U22pvNeDsJ.LrOFS9n6Zne1.lbdCTNszozKBVwK1qI8px5iXY6GK6';
  const match=await bcrypt.compare(password,row?.password_hash||fallback);
  if(!row||!row.is_active||!match){await pause(350);throw err('Sai tài khoản hoặc mật khẩu',401);}
  setSession(res,makeSession(row.id));
  const user=await currentUser(req); // cookie request chưa có, trả về dữ liệu vừa tra lại theo id.
  const rows=await sql(`SELECT u.id,u.username,u.full_name,u.role,u.department_id,d.code AS department_code,d.name AS department_name
   FROM app_users u LEFT JOIN departments d ON d.id=u.department_id WHERE u.id=$1`,[row.id]);
  return ok(res,{user:rows[0]});
 }catch(e){return failure(res,e);}
}
