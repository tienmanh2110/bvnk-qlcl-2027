import {db,sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,numericInt,err,failure} from '../lib/http.mjs';
import {requireUser,limitDepartment} from '../lib/auth.mjs';
function parsePeriod(src){
 const year=numericInt(src.year??2027,2020,2100,'Năm');
 const period_type=String(src.period_type||'MONTH').toUpperCase();
 if(!['MONTH','QUARTER','YEAR'].includes(period_type))throw err('Chu kỳ báo cáo không hợp lệ');
 const rawNo=period_type==='YEAR'?0:(period_type==='QUARTER'?(src.quarter??src.period_no??1):(src.month??src.period_no??1));
 const period_no=period_type==='YEAR'?0:numericInt(rawNo,1,period_type==='QUARTER'?4:12,period_type==='QUARTER'?'Quý':'Tháng');
 return {year,period_type,period_no};
}
async function deptFor(user,code){const deps=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE');return limitDepartment(user,String(code||user.department_code||''),deps);}
function assertPeriodDepartment(department,period){
 if(period.period_type==='QUARTER'&&department.code!=='CSKH')throw err('Chu kỳ theo quý chỉ áp dụng cho chỉ số 7 và 8 của Bộ phận Chăm sóc khách hàng.');
}
function valueOf(raw,type){
 if(raw===null||raw===undefined||raw==='') return {value_number:null,value_text:null};
 if(type==='TEXT') {const t=String(raw);if(t.length>2000)throw err('Nội dung vượt quá 2000 ký tự');return {value_number:null,value_text:t};}
 const text=String(raw).trim().replace(',','.');
 if(!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)||text.length>35||!Number.isFinite(Number(text)))throw err('Giá trị số không hợp lệ');
 return {value_number:text,value_text:null};
}
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 try{
  const user=await requireUser(req,res);if(!user)return;
  if(req.method==='GET'){
    const p=parsePeriod(req.query);const d=await deptFor(user,req.query.department_code);assertPeriodDepartment(d,p);
    const [r]=await sql('SELECT id,status,submitted_at,approved_at,updated_at FROM reports WHERE owner_department_id=$1 AND report_year=$2 AND period_type=$3 AND period_no=$4',[d.id,p.year,p.period_type,p.period_no]);
    const values=r?await sql('SELECT rv.indicator_id,rv.item_id,rv.field_id,rv.value_number,rv.value_text FROM report_values rv WHERE rv.report_id=$1',[r.id]):[];
    const notes=r?await sql("SELECT item_id,indicator_id,note_text FROM report_notes WHERE report_id=$1 AND note_type='GENERAL'",[r.id]):[];
    return ok(res,{department:d,period:p,report:r||null,values,notes});
  }
  if(rejectCrossOrigin(req,res))return;
  const body=dataBody(req);
  const p=parsePeriod(body);const d=await deptFor(user,body.department_code);assertPeriodDepartment(d,p);
  const action=String(body.action||'save');
  if(!['save','submit','return'].includes(action))throw err('Hành động không hợp lệ');
  const client=await db().connect();
  try{
   await client.query('BEGIN');
   const existing=await client.query('SELECT id,status FROM reports WHERE owner_department_id=$1 AND report_year=$2 AND period_type=$3 AND period_no=$4 FOR UPDATE',[d.id,p.year,p.period_type,p.period_no]);
   if(action==='return'){
     if(!['admin','qlcl_manager'].includes(user.role)) throw err('Chỉ người quản lý có quyền mở lại báo cáo',403);
     if(!existing.rows[0])throw err('Không tìm thấy báo cáo',404);
     await client.query("UPDATE reports SET status='RETURNED',updated_at=now() WHERE id=$1",[existing.rows[0].id]);
     await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id) VALUES ($1,'RETURN','report',$2)`,[user.id,String(existing.rows[0].id)]);
     await client.query('COMMIT');return ok(res,{message:'Đã mở lại báo cáo để chỉnh sửa'});
   }
   let report=existing.rows[0];
   if(report&&['SUBMITTED','APPROVED'].includes(report.status))throw err('Báo cáo đã gửi/đã duyệt, không thể chỉnh sửa. Liên hệ quản lý để mở lại.',409);
   if(!report){const created=await client.query(`INSERT INTO reports(owner_department_id,report_year,period_type,period_no,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id,status`,[d.id,p.year,p.period_type,p.period_no,user.id]);report=created.rows[0];}
   // Cùng quy tắc chọn biểu mẫu với /api/catalog và /api/overview:
   // năm 2026 ưu tiên cấu hình riêng; nếu chưa có thì dùng cấu hình hiệu lực năm 2027.
   const authorized=await client.query(`WITH year_indicators AS (
      SELECT i.*
      FROM indicators i
      WHERE i.is_active=TRUE
        AND i.valid_from_year<=$3
        AND (i.valid_to_year IS NULL OR i.valid_to_year>=$3)
    ),
    reference_indicators AS (
      SELECT i.*
      FROM indicators i
      WHERE i.is_active=TRUE
        AND i.valid_from_year<=2027
        AND (i.valid_to_year IS NULL OR i.valid_to_year>=2027)
    ),
    effective_indicators AS (
      SELECT * FROM year_indicators
      UNION ALL
      SELECT ref.*
      FROM reference_indicators ref
      WHERE $3=2026
        AND NOT EXISTS (
          SELECT 1 FROM year_indicators y
          WHERE y.owner_department_id=ref.owner_department_id
            AND y.period_type=ref.period_type
        )
    )
    SELECT i.id AS indicator_id,ii.id AS item_id,f.id AS field_id,f.data_type
    FROM effective_indicators i
    JOIN indicator_items ii ON ii.indicator_id=i.id
    JOIN indicator_fields f ON f.indicator_id=i.id AND f.value_source='INPUT'
    WHERE i.owner_department_id=$1 AND i.period_type=$2 AND i.is_active=TRUE
      AND ($2 <> 'QUARTER' OR i.code IN (7,8))`,[d.id,p.period_type,p.year]);
   const valid=new Map(authorized.rows.map(x=>[`${x.indicator_id}:${x.item_id}:${x.field_id}`,x]));
   if(p.period_type==='QUARTER'&&valid.size===0)throw err('Chỉ số 7 và 8 chưa được cấu hình chu kỳ quý. Hãy chạy SQL nâng cấp trước khi nhập.');
   const entries=body.entries;
   if(!Array.isArray(entries)||entries.length>700)throw err('Danh sách dữ liệu không hợp lệ');
   const unique=new Set();
   for(const entry of entries){
     if(!entry||typeof entry!=='object')throw err('Dữ liệu không hợp lệ');
     const k=`${entry.indicator_id}:${entry.item_id}:${entry.field_id}`;
     const matched=valid.get(k);
     if(!matched||unique.has(k))throw err('Dòng báo cáo không hợp lệ hoặc bị trùng');
     unique.add(k);
     const v=valueOf(entry.value,matched.data_type);
     if(v.value_number===null&&v.value_text===null){await client.query('DELETE FROM report_values WHERE report_id=$1 AND item_id=$2 AND field_id=$3',[report.id,matched.item_id,matched.field_id]);continue;}
     await client.query(`INSERT INTO report_values(report_id,indicator_id,item_id,field_id,value_number,value_text,updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (report_id,item_id,field_id) DO UPDATE SET value_number=EXCLUDED.value_number,value_text=EXCLUDED.value_text,updated_by=EXCLUDED.updated_by,updated_at=now()`,
       [report.id,matched.indicator_id,matched.item_id,matched.field_id,v.value_number,v.value_text,user.id]);
   }
   if(Array.isArray(body.notes)) {
     if(body.notes.length>150)throw err('Quá nhiều ghi chú');
     const allowedNotes=new Set(authorized.rows.map(x=>`${x.indicator_id}:${x.item_id}`));
     for(const n of body.notes){const key=`${n.indicator_id}:${n.item_id}`;if(!allowedNotes.has(key))throw err('Ghi chú không hợp lệ'); const note=String(n.text||'').trim();if(note.length>2000)throw err('Ghi chú quá dài');
       if(note)await client.query(`INSERT INTO report_notes(report_id,indicator_id,item_id,note_type,note_text,updated_by)
         VALUES ($1,$2,$3,'GENERAL',$4,$5) ON CONFLICT(report_id,item_id,note_type) DO UPDATE SET note_text=EXCLUDED.note_text,updated_by=EXCLUDED.updated_by,updated_at=now()`,[report.id,n.indicator_id,n.item_id,note,user.id]);
       else await client.query("DELETE FROM report_notes WHERE report_id=$1 AND item_id=$2 AND note_type='GENERAL'",[report.id,n.item_id]);
     }
   }
   if(action==='submit'){
      if(valid.size===0)throw err('Khoa/phòng chưa có chỉ số của kỳ này');
      const c=await client.query(`SELECT COUNT(*)::int AS n FROM report_values rv
       JOIN indicator_fields f ON f.id=rv.field_id AND f.value_source='INPUT'
       WHERE rv.report_id=$1`,[report.id]);
      if(c.rows[0].n<valid.size)throw err(`Còn thiếu ${valid.size-c.rows[0].n} ô dữ liệu. Hãy nhập đủ trước khi gửi.`);
      await client.query("UPDATE reports SET status='SUBMITTED',submitted_at=now(),updated_at=now() WHERE id=$1",[report.id]);
   }else{await client.query("UPDATE reports SET status='DRAFT',updated_at=now() WHERE id=$1",[report.id]);}
   await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata) VALUES ($1,$2,'report',$3,$4::jsonb)`,[user.id,action.toUpperCase(),String(report.id),JSON.stringify({department:d.code,year:p.year,period_type:p.period_type,period_no:p.period_no})]);
   await client.query('COMMIT');return ok(res,{message:action==='submit'?'Đã gửi báo cáo thành công':'Đã lưu báo cáo',report_id:report.id,status:action==='submit'?'SUBMITTED':'DRAFT'});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }catch(e){return failure(res,e);}
}
