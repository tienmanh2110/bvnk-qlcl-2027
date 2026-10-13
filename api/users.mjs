import bcrypt from 'bcryptjs';
import {sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
import {requireUser,requireAdmin} from '../lib/auth.mjs';
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try {
   const user=await requireUser(req,res);if(!user)return;
   requireAdmin(user);
   if(req.method==='GET'){
     const rows=await sql(`SELECT u.id,u.username,u.full_name,u.role,u.is_active,d.code AS department_code,d.name AS department_name
       FROM app_users u LEFT JOIN departments d ON d.id=u.department_id ORDER BY u.id`);
     return ok(res,{users:rows});
   }
   if(rejectCrossOrigin(req,res))return;
   const b=dataBody(req);if(b.action!=='create')throw err('Phiên bản này chỉ hỗ trợ tạo tài khoản mới');
   const username=String(b.username||'').trim().toLowerCase();
   const full_name=String(b.full_name||'').trim();
   const role=String(b.role||'department');
   const password=String(b.password||'');
   if(!/^[a-z0-9._-]{3,40}$/.test(username))throw err('Tên đăng nhập chỉ dùng chữ thường, số, dấu chấm, gạch ngang hoặc gạch dưới (3–40 ký tự)');
   if(!full_name||full_name.length>120||password.length<12||password.length>128)throw err('Họ tên không hợp lệ hoặc mật khẩu chưa đủ 12 ký tự');
   if(!['department','qlcl_manager'].includes(role))throw err('Vai trò không hợp lệ');
   let depId=null;
   if(role==='department'){
     const rows=await sql('SELECT id FROM departments WHERE code=$1 AND is_active=TRUE',[String(b.department_code||'')]);
     if(!rows[0])throw err('Chọn khoa/phòng hợp lệ');
     depId=rows[0].id;
   }
   const hash=await bcrypt.hash(password,12);
   const rows=await sql('INSERT INTO app_users(username,full_name,password_hash,role,department_id) VALUES ($1,$2,$3,$4,$5) RETURNING id,username,full_name,role',
     [username,full_name,hash,role,depId]);
   await sql(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id) VALUES ($1,'CREATE_USER','app_user',$2)`,[user.id,String(rows[0].id)]);
   return ok(res,{message:'Đã tạo tài khoản',user:rows[0]},201);
 }catch(e){return failure(res,e);}
}
