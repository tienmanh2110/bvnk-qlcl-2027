export function ok(res, payload = {}, status=200) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  return res.status(status).json(payload);
}
export function method(req, res, accepted) {
  if (!accepted.includes(req.method)) {res.setHeader('Allow',accepted.join(', '));ok(res,{error:'Phương thức không được hỗ trợ'},405); return false;}
  return true;
}
export function rejectCrossOrigin(req, res) {
  const origin=req.headers.origin;
  if (!origin) return false;
  try {
    const expected=(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();
    if (new URL(origin).host===expected) return false;
  } catch {}
  ok(res,{error:'Yêu cầu không hợp lệ'},403); return true;
}
export function failure(res, error) {
  console.error('API error:',error);
  if (error?.status) return ok(res,{error:error.message},error.status);
  if (error?.code==='23505') return ok(res,{error:'Thông tin đã tồn tại'},409);
  if (error?.code==='23503'||error?.code==='23514'||error?.code==='22P02') return ok(res,{error:'Dữ liệu không hợp lệ'},400);
  return ok(res,{error:'Lỗi máy chủ. Kiểm tra Vercel Logs hoặc kết nối Neon.'},500);
}
export function err(message, status=400){const e=new Error(message);e.status=status;return e;}
export function numericInt(value, min, max, label) {
  const v = Number(value);
  if (!Number.isInteger(v)||v<min||v>max) throw err(`${label} không hợp lệ`);
  return v;
}
export function dataBody(req) { const body=req.body; if (!body||Array.isArray(body)||typeof body!=='object') throw err('Yêu cầu JSON không hợp lệ'); return body; }
