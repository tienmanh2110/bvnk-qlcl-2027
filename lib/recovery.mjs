// BVNK QLCL – dữ liệu định danh tối thiểu cho hỗ trợ quên mật khẩu.
// Không lưu CCCD đầy đủ; chỉ lưu HMAC của 4 số cuối để đối chiếu sơ bộ.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {err} from './http.mjs';
function key(){
 const k=process.env.SESSION_SECRET;
 if(!k||k.length<32)throw new Error('Thiếu SESSION_SECRET');
 return k;
}
export function digest(namespace,value){return createHmac('sha256',key()).update(`${namespace}:${value}`).digest('hex');}
export function phone(v){
 const s=String(v??'').replace(/[\s.\-]/g,'').trim();
 if(!s)return null;
 if(!/^0\d{9}$/.test(s))throw err('Số điện thoại phải có 10 chữ số, bắt đầu bằng 0');
 return s;
}
export function cccdHash(v){
 const s=String(v??'').trim();
 if(!s)return null;
 if(!/^\d{12}$/.test(s))throw err('CCCD phải gồm 12 chữ số');
 return digest('bvnk-cccd-last4-v1',s.slice(-4));
}
export function contactPatch(body,current={}){
 let phone_number=current.phone_number??null;
 if(body.clear_phone===true)phone_number=null;
 else if(String(body.phone_number??'').trim())phone_number=phone(body.phone_number);
 let cccd_last4_hmac=current.cccd_last4_hmac??null;
 if(body.clear_cccd===true)cccd_last4_hmac=null;
 else if(String(body.cccd??'').trim())cccd_last4_hmac=cccdHash(body.cccd);
 return {phone_number,cccd_last4_hmac};
}
export function maskedPhone(v){return v?'******'+String(v).slice(-4):null;}
export function verifiedLast4(method,provided,user){
 if(!/^\d{4}$/.test(provided))return false;
 const stored=method==='phone'&&user.phone_number?digest('bvnk-phone-last4-v1',String(user.phone_number).slice(-4)):
     method==='cccd'?user.cccd_last4_hmac:null;
 const test=digest(method==='phone'?'bvnk-phone-last4-v1':'bvnk-cccd-last4-v1',provided);
 if(!stored||stored.length!==test.length)return false;
 return timingSafeEqual(Buffer.from(stored,'hex'),Buffer.from(test,'hex'));
}
