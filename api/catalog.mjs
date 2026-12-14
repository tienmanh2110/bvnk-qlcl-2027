import {sql} from '../lib/db.mjs';
import {ok,method,numericInt,failure} from '../lib/http.mjs';
import {requireUser,canAccess} from '../lib/auth.mjs';

export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 try {
  const u=await requireUser(req,res);if(!u)return;
  const year=numericInt(req.query.year||2027,2020,2100,'Năm');

  const departments=await sql('SELECT id,code,name FROM departments WHERE is_active=TRUE ORDER BY id');
  const accessible=departments.filter(d=>canAccess(u,d.id));

  // Dùng cùng quy tắc chọn biểu mẫu với API tổng quan và API lưu báo cáo:
  // năm 2026 ưu tiên cấu hình riêng; nếu chưa có thì dùng cấu hình hiệu lực năm 2027.
  const indicators=await sql(`WITH year_indicators AS (
    SELECT i.*
    FROM indicators i
    WHERE i.is_active=TRUE
      AND i.valid_from_year<=$1
      AND (i.valid_to_year IS NULL OR i.valid_to_year>=$1)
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
    WHERE $1=2026
      AND NOT EXISTS (
        SELECT 1 FROM year_indicators y
        WHERE y.owner_department_id=ref.owner_department_id
          AND y.period_type=ref.period_type
      )
  )
  SELECT i.id,i.code,i.title,i.period_type,i.owner_department_id,i.quarter_rollup,
         d.code AS department_code,d.name AS department_name
  FROM effective_indicators i
  JOIN departments d ON d.id=i.owner_department_id
  WHERE d.is_active=TRUE
  ORDER BY i.code`,[year]);

  const allowedIndicators=indicators.filter(i=>canAccess(u,i.owner_department_id));
  const ids=allowedIndicators.map(x=>x.id);
  const items=ids.length
    ?await sql('SELECT id,indicator_id,label,sort_order FROM indicator_items WHERE indicator_id=ANY($1::bigint[]) ORDER BY indicator_id,sort_order',[ids])
    :[];
  const fields=ids.length
    ?await sql('SELECT id,indicator_id,field_key,label,data_type,value_source,sort_order FROM indicator_fields WHERE indicator_id=ANY($1::bigint[]) ORDER BY indicator_id,sort_order',[ids])
    :[];

  return ok(res,{user:u,departments:accessible,indicators:allowedIndicators,items,fields});
 }catch(e){return failure(res,e);}
}
