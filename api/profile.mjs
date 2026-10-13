import bcrypt from 'bcryptjs';
import {db} from '../lib/db.mjs';
import {currentUser,makeSession,setSession} from '../lib/auth.mjs';
import {ok,method,rejectCrossOrigin,dataBody,err,failure} from '../lib/http.mjs';
export default async function handler(req,res){
  if(!method(req,res,['POST']))return;
  try{
    if(rejectCrossOrigin(req,res))return;
    const user=await currentUser(req);if(!user)return ok(res,{error:'Vui lòng đăng nhập'},401);
    const body=dataBody(req);
    if(body.action!=='change_password')throw err('Hành động không hợp lệ');
    const oldPwd=String(body.current_password||''),newPwd=String(body.new_password||'');
    if(newPwd.length<12||newPwd.length>128||newPwd===oldPwd)throw err('Mật khẩu mới phải khác mật khẩu cũ và dài từ 12 đến 128 ký tự');
    const client=await db().connect();
    try{
      await client.query('BEGIN');
      const rows=await client.query('SELECT password_hash,session_version FROM app_users WHERE id=$1 AND is_active=TRUE FOR UPDATE',[user.id]);
      if(!rows.rows[0]||!await bcrypt.compare(oldPwd,rows.rows[0].password_hash))throw err('Mật khẩu hiện tại không đúng',403);
      const hash=await bcrypt.hash(newPwd,12);
      const result=await client.query(`UPDATE app_users SET password_hash=$1,must_change_password=FALSE,
         session_version=session_version+1 WHERE id=$2 RETURNING session_version`,[hash,user.id]);
      await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id) VALUES ($1,'CHANGE_PASSWORD','app_user',$2)`,[user.id,String(user.id)]);
      await client.query('COMMIT');
      setSession(res,makeSession(user.id,result.rows[0].session_version));
      return ok(res,{message:'Đã đổi mật khẩu thành công',user:{...user,must_change_password:false,session_version:result.rows[0].session_version}});
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }catch(e){return failure(res,e);}
}
