import bcrypt from 'bcryptjs';
import { db, sql } from '../lib/db.mjs';
import { ok,method,rejectCrossOrigin,dataBody,err,failure } from '../lib/http.mjs';
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try {
  if(req.method==='GET') {const x=await sql('SELECT count(*)::int AS count FROM app_users');return ok(res,{needs_setup:x[0].count===0});}
  if(rejectCrossOrigin(req,res)) return;
  const token=process.env.SETUP_TOKEN;
  if(!token||token.length<24) throw err('SETUP_TOKEN chưa được cấu hình đúng',503);
  const body=dataBody(req);
  // Không để lộ mã setup và không tạo admin nếu đã có bất kỳ tài khoản nào.
  if(typeof body.setup_token!=='string'||body.setup_token!==token) throw err('Mã thiết lập không đúng',403);
  const username=String(body.username||'').trim().toLowerCase();
  const password=String(body.password||'');
  const fullName=String(body.full_name||'Quản trị hệ thống').trim();
  if(!/^[a-z0-9._-]{3,40}$/.test(username)||password.length<12||password.length>128||fullName.length>120) throw err('Tên đăng nhập hoặc mật khẩu không hợp lệ (mật khẩu tối thiểu 12 ký tự)');
  const hash=await bcrypt.hash(password,12);
  const client=await db().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(44002127)');
    const r=await client.query('SELECT count(*)::int AS count FROM app_users');
    if(r.rows[0].count>0) throw err('Hệ thống đã có tài khoản quản trị',409);
    await client.query(`INSERT INTO app_users(username,full_name,password_hash,role) VALUES ($1,$2,$3,'admin')`,[username,fullName,hash]);
    await client.query('COMMIT');
    return ok(res,{message:'Đã tạo tài khoản quản trị. Vui lòng đăng nhập.'},201);
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }catch(e){return failure(res,e);}
}
