import {db,sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,numericInt,err,failure} from '../lib/http.mjs';
import {requireUser,limitDepartment} from '../lib/auth.mjs';

function valueOf(raw,type){
  if(raw===null||raw===undefined||raw==='')return {value_number:null,value_text:null};
  if(type==='TEXT'){
    const text=String(raw);
    if(text.length>2000)throw err('Nội dung vượt quá 2.000 ký tự');
    return {value_number:null,value_text:text};
  }
  const text=String(raw).trim().replace(',','.');
  if(!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)||text.length>35||!Number.isFinite(Number(text)))throw err('Giá trị số không hợp lệ');
  return {value_number:text,value_text:null};
}

export default async function handler(req,res){
  if(!method(req,res,['POST']))return;
  try{
    const user=await requireUser(req,res);if(!user)return;
    if(rejectCrossOrigin(req,res))return;
    const body=dataBody(req);
    const year=numericInt(body.year??2027,2020,2100,'Năm');
    const departments=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE');
    const department=limitDepartment(user,String(body.department_code||user.department_code||''),departments);
    if(!Array.isArray(body.months)||body.months.length<1||body.months.length>12)throw err('Danh sách tháng import không hợp lệ');

    const months=[];const seenMonths=new Set();
    for(const raw of body.months){
      if(!raw||typeof raw!=='object')throw err('Dữ liệu tháng không hợp lệ');
      const month=numericInt(raw.month,1,12,'Tháng');
      if(seenMonths.has(month))throw err(`Tháng ${month} bị lặp trong file import`);
      seenMonths.add(month);
      if(!Array.isArray(raw.entries)||raw.entries.length>700)throw err(`Danh sách số liệu tháng ${month} không hợp lệ`);
      if(!Array.isArray(raw.notes)||raw.notes.length>150)throw err(`Danh sách ghi chú tháng ${month} không hợp lệ`);
      if(!raw.entries.length&&!raw.notes.length)continue;
      months.push({month,entries:raw.entries,notes:raw.notes});
    }
    if(!months.length)throw err('Không có dữ liệu để lưu');

    // Giữ nguyên quy tắc chọn biểu mẫu của API báo cáo: năm 2026 dùng cấu hình riêng,
    // nếu chưa có thì tham chiếu cấu hình hiệu lực năm 2027.
    const authorized=await sql(`WITH year_indicators AS (
      SELECT i.* FROM indicators i
      WHERE i.is_active=TRUE AND i.valid_from_year<=$2
        AND (i.valid_to_year IS NULL OR i.valid_to_year>=$2)
    ), reference_indicators AS (
      SELECT i.* FROM indicators i
      WHERE i.is_active=TRUE AND i.valid_from_year<=2027
        AND (i.valid_to_year IS NULL OR i.valid_to_year>=2027)
    ), effective_indicators AS (
      SELECT * FROM year_indicators
      UNION ALL
      SELECT ref.* FROM reference_indicators ref
      WHERE $2=2026 AND NOT EXISTS (
        SELECT 1 FROM year_indicators y
        WHERE y.owner_department_id=ref.owner_department_id AND y.period_type=ref.period_type
      )
    )
    SELECT i.id AS indicator_id,ii.id AS item_id,f.id AS field_id,f.data_type
    FROM effective_indicators i
    JOIN indicator_items ii ON ii.indicator_id=i.id
    JOIN indicator_fields f ON f.indicator_id=i.id AND f.value_source='INPUT'
    WHERE i.owner_department_id=$1 AND i.period_type='MONTH' AND i.is_active=TRUE`,[department.id,year]);
    const valid=new Map(authorized.map(row=>[`${row.indicator_id}:${row.item_id}:${row.field_id}`,row]));
    if(!valid.size)throw err('Khoa/phòng chưa được cấu hình chỉ số báo cáo tháng trong năm này');
    const allowedNotes=new Set(authorized.map(row=>`${row.indicator_id}:${row.item_id}`));

    // Xác thực toàn bộ payload trước khi mở transaction để tránh ghi một phần dữ liệu.
    const normalized=[];
    for(const month of months){
      const uniqueEntries=new Set();const entries=[];
      for(const entry of month.entries){
        if(!entry||typeof entry!=='object')throw err(`Dữ liệu tháng ${month.month} không hợp lệ`);
        const indicator_id=numericInt(entry.indicator_id,1,Number.MAX_SAFE_INTEGER,'Mã chỉ số');
        const item_id=numericInt(entry.item_id,1,Number.MAX_SAFE_INTEGER,'Mã hạng mục');
        const field_id=numericInt(entry.field_id,1,Number.MAX_SAFE_INTEGER,'Mã trường dữ liệu');
        const key=`${indicator_id}:${item_id}:${field_id}`;
        const matched=valid.get(key);
        if(!matched||uniqueEntries.has(key))throw err(`Tháng ${month.month}: dòng dữ liệu không hợp lệ hoặc bị trùng`);
        uniqueEntries.add(key);
        const value=valueOf(entry.value,matched.data_type);
        if(value.value_number===null&&value.value_text===null)continue;
        entries.push({indicator_id,item_id,field_id,...value});
      }
      const uniqueNotes=new Set();const notes=[];
      for(const note of month.notes){
        if(!note||typeof note!=='object')throw err(`Ghi chú tháng ${month.month} không hợp lệ`);
        const indicator_id=numericInt(note.indicator_id,1,Number.MAX_SAFE_INTEGER,'Mã chỉ số ghi chú');
        const item_id=numericInt(note.item_id,1,Number.MAX_SAFE_INTEGER,'Mã hạng mục ghi chú');
        const key=`${indicator_id}:${item_id}`;
        if(!allowedNotes.has(key)||uniqueNotes.has(key))throw err(`Tháng ${month.month}: ghi chú không hợp lệ hoặc bị trùng`);
        uniqueNotes.add(key);
        const text=String(note.text??'').trim();
        if(!text)continue; // Ghi chú trống không xóa ghi chú cũ.
        if(text.length>2000)throw err(`Tháng ${month.month}: ghi chú vượt quá 2.000 ký tự`);
        notes.push({indicator_id,item_id,note_text:text});
      }
      if(!entries.length&&!notes.length)continue;
      normalized.push({month:month.month,entries,notes});
    }
    if(!normalized.length)throw err('Không có giá trị hoặc ghi chú khác rỗng để lưu');

    const client=await db().connect();
    try{
      await client.query('BEGIN');
      const monthNos=normalized.map(x=>x.month).sort((a,b)=>a-b);
      const locked=await client.query(`SELECT period_no,status FROM reports
        WHERE owner_department_id=$1 AND report_year=$2 AND period_type='MONTH'
          AND period_no=ANY($3::smallint[]) ORDER BY period_no FOR UPDATE`,[department.id,year,monthNos]);
      const lockedMonths=locked.rows.filter(r=>['SUBMITTED','APPROVED'].includes(r.status)).map(r=>Number(r.period_no));
      if(lockedMonths.length)throw err(`Tháng ${lockedMonths.join(', ')} đã gửi/đã duyệt. Quản lý phải mở lại trước khi import.`,409);
      const reportMap=new Map(locked.rows.map(r=>[Number(r.period_no),r]));
      const saved=[];

      for(const month of normalized){
        let report=reportMap.get(month.month);
        if(!report){
          const created=await client.query(`INSERT INTO reports(owner_department_id,report_year,period_type,period_no,created_by)
            VALUES ($1,$2,'MONTH',$3,$4) ON CONFLICT(owner_department_id,report_year,period_type,period_no)
            DO NOTHING RETURNING id,status`,[department.id,year,month.month,user.id]);
          if(created.rows[0])report=created.rows[0];
          else{
            const retry=await client.query(`SELECT id,status FROM reports WHERE owner_department_id=$1 AND report_year=$2 AND period_type='MONTH' AND period_no=$3 FOR UPDATE`,[department.id,year,month.month]);
            report=retry.rows[0];
            if(!report)throw err(`Không thể tạo báo cáo tháng ${month.month}`,409);
            if(['SUBMITTED','APPROVED'].includes(report.status))throw err(`Tháng ${month.month} vừa được gửi/duyệt. Hãy mở lại trước khi import.`,409);
          }
        }
        if(month.entries.length){
          await client.query(`INSERT INTO report_values(report_id,indicator_id,item_id,field_id,value_number,value_text,updated_by)
            SELECT $1,x.indicator_id,x.item_id,x.field_id,x.value_number,x.value_text,$3
            FROM jsonb_to_recordset($2::jsonb) AS x(
              indicator_id BIGINT,item_id BIGINT,field_id BIGINT,value_number NUMERIC,value_text TEXT
            )
            ON CONFLICT(report_id,item_id,field_id) DO UPDATE SET
              value_number=EXCLUDED.value_number,value_text=EXCLUDED.value_text,
              updated_by=EXCLUDED.updated_by,updated_at=now()`,
            [report.id,JSON.stringify(month.entries),user.id]);
        }
        if(month.notes.length){
          await client.query(`INSERT INTO report_notes(report_id,indicator_id,item_id,note_type,note_text,updated_by)
            SELECT $1,x.indicator_id,x.item_id,'GENERAL',x.note_text,$3
            FROM jsonb_to_recordset($2::jsonb) AS x(indicator_id BIGINT,item_id BIGINT,note_text TEXT)
            ON CONFLICT(report_id,item_id,note_type) DO UPDATE SET
              note_text=EXCLUDED.note_text,updated_by=EXCLUDED.updated_by,updated_at=now()`,
            [report.id,JSON.stringify(month.notes),user.id]);
        }
        await client.query("UPDATE reports SET status='DRAFT',updated_at=now() WHERE id=$1",[report.id]);
        await client.query(`INSERT INTO audit_logs(actor_id,event_type,object_type,object_id,metadata)
          VALUES ($1,'IMPORT_MONTHS','report',$2,$3::jsonb)`,
          [user.id,String(report.id),JSON.stringify({department:department.code,year,period_type:'MONTH',period_no:month.month,values:month.entries.length,notes:month.notes.length})]);
        saved.push({month:month.month,report_id:report.id,values:month.entries.length,notes:month.notes.length});
      }
      await client.query('COMMIT');
      return ok(res,{message:`Đã lưu dữ liệu ${saved.length} tháng thành bản nháp`,saved_months:saved});
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }catch(e){return failure(res,e);}
}
