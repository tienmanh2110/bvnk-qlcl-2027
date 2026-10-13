import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from './db.mjs';
import { ok, err } from './http.mjs';

const COOKIE='bvnk_qlcl_session';
const HOURS=10;
function secret(){const s=process.env.SESSION_SECRET;if(!s||s.length<32)throw new Error('SESSION_SECRET phải dài tối thiểu 32 ký tự');return s;}
function mac(str){return createHmac('sha256',secret()).update(str).digest('base64url');}
export function makeSession(id,version){
  const data=Buffer.from(JSON.stringify({id:String(id),v:Number(version),exp:Date.now()+HOURS*3600*1000})).toString('base64url');
  return `${data}.${mac(data)}`;
}
function validateCookie(token){
  if(!token)return null;
  const [d,s,...rest]=String(token).split('.');
  if(!d||!s||rest.length)return null;
  const expected=Buffer.from(mac(d));const given=Buffer.from(s);
  if(expected.length!==given.length||!timingSafeEqual(expected,given))return null;
  const p=JSON.parse(Buffer.from(d,'base64url').toString('utf8'));
  if(!p.id||!Number.isSafeInteger(Number(p.id))||!Number.isInteger(p.v)||!p.exp||p.exp<Date.now())return null;
  return p;
}
function cookieFromHeader(raw=''){
  const c=raw.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));
  return c?decodeURIComponent(c.substring(COOKIE.length+1)):null;
}
export function setSession(res,token){res.setHeader('Set-Cookie',`${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${HOURS*3600}`);}
export function clearSession(res){res.setHeader('Set-Cookie',`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);}
export async function currentUser(req){
  let session;
  try{session=validateCookie(cookieFromHeader(req.headers.cookie||''));}catch{return null;}
  if(!session)return null;
  const rows=await sql(`SELECT u.id,u.username,u.full_name,u.role,u.department_id,u.must_change_password,u.session_version,
    d.code AS department_code,d.name AS department_name
    FROM app_users u
    LEFT JOIN departments d ON d.id=u.department_id
    LEFT JOIN employees e ON e.user_id=u.id
    WHERE u.id=$1 AND u.is_active=TRUE AND u.session_version=$2
      AND (u.department_id IS NULL OR d.is_active=TRUE)
      AND (e.id IS NULL OR e.is_active=TRUE)`,[session.id,session.v]);
  return rows[0]||null;
}
export async function requireUser(req,res){
  const user=await currentUser(req);
  if(!user){ok(res,{error:'Vui lòng đăng nhập'},401);return null;}
  if(user.must_change_password){ok(res,{error:'Bạn cần đổi mật khẩu trước khi sử dụng hệ thống.',code:'PASSWORD_CHANGE_REQUIRED'},403);return null;}
  return user;
}
export function canAccess(user,department_id){return ['admin','qlcl_manager'].includes(user.role)||String(user.department_id)===String(department_id);}
export function requireAdmin(user){if(user.role!=='admin')throw err('Không có quyền quản trị',403);}
export function limitDepartment(user,requested,departments){
  const d=departments.find(x=>x.code===requested);
  if(!d)throw err('Không tìm thấy khoa/phòng',404);
  if(!canAccess(user,d.id))throw err('Không có quyền truy cập khoa/phòng này',403);
  return d;
}
