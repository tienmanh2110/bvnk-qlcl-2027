// BVNK QLCL v1.8 – khôi phục mật khẩu tự phục vụ.
// 4 số cuối SĐT/CCCD là yếu tố xác minh yếu; quy trình có chặn thử sai,
// mã xác nhận ngắn hạn và vô hiệu hóa phiên cũ sau khi đổi mật khẩu.
// Không áp dụng tự phục hồi bằng 4 số cuối cho tài khoản admin.
import bcrypt from 'bcryptjs';
import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {db} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody} from '../lib/http.mjs';
import {digest,verifiedLast4} from '../lib/recovery.mjs';
import {clearSession} from '../lib/auth.mjs';

const VERIFY_FAILURE='Thông tin xác minh không đúng hoặc đã vượt giới hạn thử. Vui lòng kiểm tra lại hoặc liên hệ quản trị viên.';
const TOKEN_FAILURE='Phiên xác minh đã hết hạn hoặc không còn hợp lệ. Vui lòng xác minh lại.';
const TOKEN_TTL_MS=5*60*1000;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const secret=()=>{
  const s=process.env.SESSION_SECRET;
  if(!s||s.length<32)throw new Error('Thiếu SESSION_SECRET');
  return s;
};
function sign(raw){return createHmac('sha256',secret()).update('bvnk-forgot-reset-v1:'+raw).digest('base64url');}
function issueToken(id,version){
  const raw=Buffer.from(JSON.stringify({id:String(id),v:Number(version),exp:Date.now()+TOKEN_TTL_MS,n:randomBytes(16).toString('hex')})).toString('base64url');
  return raw+'.'+sign(raw);
}
function readToken(token){
  if(typeof token!=='string'||token.length>1000)return null;
  const parts=token.split('.');if(parts.length!==2||!parts.every(x=>/^[a-zA-Z0-9_-]+$/.test(x)))return null;
  const expected=Buffer.from(sign(parts[0]),'utf8');
  const actual=Buffer.from(parts[1],'utf8');
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;
  try{
    const obj=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
    if(!/^\d+$/.test(obj.id)||!Number.isInteger(obj.v)||obj.v<0||
       !Number.isSafeInteger(obj.exp)||obj.exp<=Date.now()||obj.exp>Date.now()+TOKEN_TTL_MS)return null;
    return obj;
  }catch{return null;}
}
function ipFrom(req){
  // Các header này do Vercel/ngược proxy cung cấp trong môi trường sản xuất.
  return String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown')
    .split(',')[0].trim().slice(0,100);
}

async function verify(req,res,b){
  const username=String(b.username??'').trim().toLowerCase();
  const methodName=String(b.method??'');
  const last4=String(b.last4??'').trim();
  if(!/^[a-z0-9._-]{3,40}$/.test(username)||!['phone','cccd'].includes(methodName)||!/^[0-9]{4}$/.test(last4)){
    await sleep(350);return ok(res,{error:VERIFY_FAILURE},400);
  }
  const loginHash=digest('bvnk-forgot-login-v1',username);
  const ipHash=digest('bvnk-forgot-ip-v1',ipFrom(req));
  const client=await db().connect();
  try{
    await client.query('BEGIN');
    // Khóa từng login và IP trong transaction để hạn chế brute force song song.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[loginHash]);
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[ipHash]);
    const counts=(await client.query(`SELECT
      COUNT(*) FILTER (WHERE login_hash=$1 AND created_at>now()-interval '24 hours')::int AS login_day,
      COUNT(*) FILTER (WHERE ip_hash=$2 AND created_at>now()-interval '1 hour')::int AS ip_hour,
      COUNT(*) FILTER (WHERE ip_hash=$2 AND created_at>now()-interval '24 hours')::int AS ip_day
      FROM password_recovery_attempts
      WHERE created_at>now()-interval '24 hours'`,[loginHash,ipHash])).rows[0];
    if(counts.login_day>=3||counts.ip_hour>=10||counts.ip_day>=25){
      await client.query('COMMIT');await sleep(350);
      return ok(res,{error:'Bạn đã vượt giới hạn xác minh. Vui lòng thử lại sau hoặc liên hệ Admin.'},429);
    }
    await client.query('INSERT INTO password_recovery_attempts(login_hash,ip_hash) VALUES($1,$2)',[loginHash,ipHash]);
    const row=(await client.query(`SELECT u.id,u.role,u.is_active,u.phone_number,u.cccd_last4_hmac,u.session_version,
      (u.department_id IS NULL OR d.is_active=TRUE) AS department_active,
      (e.id IS NULL OR e.is_active=TRUE) AS employee_active
      FROM app_users u LEFT JOIN departments d ON d.id=u.department_id
      LEFT JOIN employees e ON e.user_id=u.id WHERE u.username=$1`,[username])).rows[0];
    const valid=row && row.role!=='admin' && row.is_active && row.department_active && row.employee_active
       && verifiedLast4(methodName,last4,row);
    await client.query('COMMIT');
    if(!valid){await sleep(350);return ok(res,{error:VERIFY_FAILURE},400);}
    return ok(res,{verified:true,reset_token:issueToken(row.id,row.session_version),expires_in_seconds:300});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}

async function reset(res,b){
  const token=readToken(b.reset_token);
  if(!token){await sleep(250);return ok(res,{error:TOKEN_FAILURE},400);}
  const password=String(b.new_password??'');
  if(password.length<12||password.length>128||Buffer.byteLength(password,'utf8')>72)
    return ok(res,{error:'Mật khẩu mới cần ít nhất 12 ký tự và không quá 72 byte UTF-8.'},400);
  const client=await db().connect();
  try{
    await client.query('BEGIN');
    const row=(await client.query(`SELECT u.id,u.username,u.role,u.is_active,u.password_hash,u.session_version,
      (u.department_id IS NULL OR d.is_active=TRUE) AS department_active,
      (e.id IS NULL OR e.is_active=TRUE) AS employee_active
      FROM app_users u LEFT JOIN departments d ON d.id=u.department_id
      LEFT JOIN employees e ON e.user_id=u.id WHERE u.id=$1 FOR UPDATE OF u`,[token.id])).rows[0];
    if(!row || row.role==='admin'||!row.is_active||!row.department_active||!row.employee_active||Number(row.session_version)!==token.v){
      await client.query('ROLLBACK');return ok(res,{error:TOKEN_FAILURE},400);
    }
    if(await bcrypt.compare(password,row.password_hash)){
      await client.query('ROLLBACK');return ok(res,{error:'Mật khẩu mới phải khác mật khẩu hiện tại.'},400);
    }
    const pwdHash=await bcrypt.hash(password,12);
    await client.query(`UPDATE app_users SET password_hash=$1,must_change_password=FALSE,
        session_version=session_version+1 WHERE id=$2`,[pwdHash,row.id]);
    await client.query(`UPDATE password_recovery_requests SET status='RESOLVED',resolved_at=now()
        WHERE user_id=$1 AND status='PENDING'`,[row.id]);
    await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata)
        VALUES($1,'SELF_RESET_PASSWORD','app_user',$2,'{}'::jsonb)`,[row.id,String(row.id)]);
    await client.query('COMMIT');
    clearSession(res); // Tất cả phiên đăng nhập cũ đều mất hiệu lực do session_version tăng.
    return ok(res,{message:'Đổi mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.'});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}

export default async function handler(req,res){
  if(!method(req,res,['POST']))return;
  if(rejectCrossOrigin(req,res))return;
  try{
    const b=dataBody(req);
    if(b.action==='verify')return await verify(req,res,b);
    if(b.action==='reset')return await reset(res,b);
    return ok(res,{error:'Thao tác không hợp lệ'},400);
  }catch(e){
    console.error('forgot API error:',e.code||e.message);
    return ok(res,{error:'Không thể xử lý lúc này. Vui lòng thử lại sau hoặc liên hệ quản trị viên.'},503);
  }
}
