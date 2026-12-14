import {db,sql} from '../lib/db.mjs';
import {ok,method,rejectCrossOrigin,dataBody,numericInt,err,failure} from '../lib/http.mjs';
import {requireUser,limitDepartment} from '../lib/auth.mjs';

function targetNumber(raw,label){
 if(raw===null||raw===undefined||String(raw).trim()==='')return null;
 const text=String(raw).trim().replace(',','.');
 if(text.length>35||!/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)||!Number.isFinite(Number(text)))throw err(`${label} không hợp lệ`);
 return text;
}
function isSharedDepartmentTargetIndicator(code){
 const match=String(code??'').match(/\d+/);
 return !!match&&[7,8].includes(Number(match[0]));
}

export default async function handler(req,res){
 if(!method(req,res,['POST']))return;
 try{
  const user=await requireUser(req,res);if(!user)return;
  if(!['admin','qlcl_manager'].includes(user.role))throw err('Chỉ Admin hoặc Quản lý QLCL được cấu hình mục tiêu',403);
  if(rejectCrossOrigin(req,res))return;
  const body=dataBody(req);
  const year=numericInt(body.year??2027,2020,2100,'Năm');
  const departments=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE');
  const dept=limitDepartment(user,String(body.department_code||''),departments);
  if(!Array.isArray(body.targets)||body.targets.length>1500)throw err('Danh sách mục tiêu không hợp lệ');

  // Mỗi chỉ số chỉ lưu một cấu hình. Riêng chỉ số 7 và 8, API nhân cấu hình đó
  // ra tất cả hạng mục của chỉ số để mọi khoa/phòng cùng được đánh giá một ngưỡng.
  const validRows=await sql(`WITH year_indicators AS (
    SELECT i.id,i.code,i.owner_department_id,i.period_type
    FROM indicators i
    WHERE i.is_active=TRUE AND i.valid_from_year<=$1
      AND (i.valid_to_year IS NULL OR i.valid_to_year>=$1)
  ), reference_indicators AS (
    SELECT i.id,i.code,i.owner_department_id,i.period_type
    FROM indicators i
    WHERE i.is_active=TRUE AND i.valid_from_year<=2027
      AND (i.valid_to_year IS NULL OR i.valid_to_year>=2027)
  ), effective_indicators AS (
    SELECT * FROM year_indicators
    UNION ALL
    SELECT ref.* FROM reference_indicators ref
    WHERE $1=2026 AND NOT EXISTS (
      SELECT 1 FROM year_indicators y
      WHERE y.owner_department_id=ref.owner_department_id
        AND y.period_type=ref.period_type
    )
  )
  SELECT DISTINCT i.id AS indicator_id,i.code AS indicator_code,ii.id AS item_id,f.id AS field_id
  FROM effective_indicators i
  JOIN indicator_items ii ON ii.indicator_id=i.id
  JOIN indicator_fields f ON f.indicator_id=i.id AND f.data_type='NUMBER'
  WHERE i.owner_department_id=$2`,[year,dept.id]);
  const allowed=new Map();
  for(const row of validRows){
   const id=String(row.indicator_id);
   if(!allowed.has(id))allowed.set(id,{code:String(row.indicator_code),pairs:new Set(),itemIds:new Set()});
   const info=allowed.get(id);
   info.pairs.add(`${row.item_id}:${row.field_id}`);
   info.itemIds.add(String(row.item_id));
  }

  const seen=new Set();
  const normalized=[];
  for(const raw of body.targets){
   if(!raw||typeof raw!=='object')throw err('Một dòng mục tiêu không hợp lệ');
   const indicatorId=Number(raw.indicator_id);
   const indicatorKey=String(indicatorId);
   const info=allowed.get(indicatorKey);
   if(!Number.isSafeInteger(indicatorId)||indicatorId<1||!info||seen.has(indicatorKey))throw err('Chỉ số mục tiêu không hợp lệ hoặc bị trùng');
   seen.add(indicatorKey);
   const comparison=String(raw.comparison||'UNSET').toUpperCase();
   if(!['UNSET','GTE','LTE','EQ','BETWEEN'].includes(comparison))throw err('Kiểu so sánh mục tiêu không hợp lệ');
   let itemIds=[],fieldId=null;
   if(comparison!=='UNSET'){
    fieldId=Number(raw.field_id);
    if(!Number.isSafeInteger(fieldId)||fieldId<1)throw err('Vui lòng chọn trường dữ liệu số của chỉ số');
    if(isSharedDepartmentTargetIndicator(info.code)){
     itemIds=[...info.itemIds].filter(itemId=>info.pairs.has(`${itemId}:${fieldId}`));
     if(!itemIds.length)throw err('Không tìm thấy hạng mục hợp lệ để áp dụng mục tiêu chung cho chỉ số 7/8');
    }else{
     const itemId=Number(raw.item_id);
     if(!Number.isSafeInteger(itemId)||itemId<1||!info.pairs.has(`${itemId}:${fieldId}`)){
      throw err('Vui lòng chọn đúng hạng mục và trường dữ liệu số của chỉ số');
     }
     itemIds=[String(itemId)];
    }
   }
   const targetMin=targetNumber(raw.target_min,'Mục tiêu');
   const targetMax=targetNumber(raw.target_max,'Ngưỡng trên');
   const note=String(raw.note||'').trim();
   if(note.length>500)throw err('Ghi chú mục tiêu không được vượt quá 500 ký tự');
   if(comparison!=='UNSET'&&targetMin===null)throw err('Vui lòng nhập giá trị mục tiêu cho tất cả chỉ số đã cấu hình');
   if(comparison==='BETWEEN'&&(targetMax===null||Number(targetMin)>Number(targetMax)))throw err('Khoảng mục tiêu không hợp lệ: giá trị Từ phải nhỏ hơn hoặc bằng Đến');
   normalized.push({indicatorId,itemIds,fieldId,comparison,targetMin,targetMax:comparison==='BETWEEN'?targetMax:null,note});
  }

  const client=await db().connect();
  try{
   await client.query('BEGIN');
   for(const target of normalized){
    // Xóa cấu hình cũ của toàn bộ hạng mục thuộc chỉ số trước khi lưu cấu hình mới.
    await client.query(`DELETE FROM indicator_field_targets t
      USING indicator_items ii
      WHERE t.item_id=ii.id AND ii.indicator_id=$1 AND t.report_year=$2`,[target.indicatorId,year]);
    if(target.comparison==='UNSET')continue;
    for(const itemId of target.itemIds){
     await client.query(`INSERT INTO indicator_field_targets
       (item_id,field_id,report_year,comparison,target_min,target_max,note,created_by,updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
       ON CONFLICT (item_id,field_id,report_year) DO UPDATE SET
        comparison=EXCLUDED.comparison,target_min=EXCLUDED.target_min,target_max=EXCLUDED.target_max,
        note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,updated_at=now()`,[
        itemId,target.fieldId,year,target.comparison,target.targetMin,target.targetMax,target.note,user.id
       ]);
    }
   }
   await client.query('COMMIT');
   return ok(res,{message:`Đã lưu mục tiêu cho ${normalized.length} chỉ số · ${dept.name} · năm ${year}. Chỉ số 7 và 8 áp dụng chung cho tất cả khoa/phòng.`});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }catch(e){return failure(res,e);}
}
