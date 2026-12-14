import {sql} from '../lib/db.mjs';
import {ok,method,numericInt,failure} from '../lib/http.mjs';
import {requireUser,canAccess} from '../lib/auth.mjs';

export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 try {
  const user=await requireUser(req,res);if(!user)return;
  const year=numericInt(req.query.year||2027,2020,2100,'Năm');
  const month=numericInt(req.query.month||1,1,12,'Tháng');
  const quarter=Math.ceil(month/3);

  // Năm 2026: ưu tiên bộ chỉ số có hiệu lực riêng cho năm 2026.
  // Nếu khoa/phòng chưa có bộ chỉ số riêng cho năm này, dùng bộ chỉ số
  // đang có hiệu lực năm 2027 làm biểu mẫu tham chiếu cho năm 2026.
  const rows=await sql(`WITH year_indicators AS (
    SELECT i.id,i.owner_department_id,i.period_type
    FROM indicators i
    WHERE i.is_active=TRUE
      AND i.valid_from_year<=$1
      AND (i.valid_to_year IS NULL OR i.valid_to_year>=$1)
  ),
  reference_indicators AS (
    SELECT i.id,i.owner_department_id,i.period_type
    FROM indicators i
    WHERE i.is_active=TRUE
      AND i.valid_from_year<=2027
      AND (i.valid_to_year IS NULL OR i.valid_to_year>=2027)
  ),
  effective_indicators AS (
    SELECT id,owner_department_id,period_type FROM year_indicators
    UNION ALL
    SELECT ref.id,ref.owner_department_id,ref.period_type
    FROM reference_indicators ref
    WHERE $1=2026
      AND NOT EXISTS (
        SELECT 1 FROM year_indicators y
        WHERE y.owner_department_id=ref.owner_department_id
          AND y.period_type=ref.period_type
      )
  )
  SELECT d.id,d.code,d.name,
    (SELECT COUNT(*)::int
     FROM indicator_items ii
     JOIN effective_indicators i ON i.id=ii.indicator_id
     JOIN indicator_fields f ON f.indicator_id=i.id AND f.value_source='INPUT'
     WHERE i.owner_department_id=d.id AND i.period_type IN ('MONTH','QUARTER')) AS expected,
    COALESCE((
      SELECT COUNT(*)::int
      FROM report_values rv
      JOIN reports r ON r.id=rv.report_id
      JOIN effective_indicators i ON i.id=rv.indicator_id
      JOIN indicator_fields f ON f.id=rv.field_id AND f.indicator_id=i.id AND f.value_source='INPUT'
      WHERE r.owner_department_id=d.id AND r.report_year=$1
        AND ((i.period_type='MONTH' AND r.period_type='MONTH' AND r.period_no=$2)
          OR (i.period_type='QUARTER' AND r.period_type='QUARTER' AND r.period_no=$3))
    ),0) AS entered,
    CASE WHEN EXISTS (
      SELECT 1 FROM effective_indicators i
      WHERE i.owner_department_id=d.id AND i.period_type='QUARTER'
    ) THEN COALESCE((
      SELECT r.status FROM reports r
      WHERE r.owner_department_id=d.id AND r.report_year=$1
        AND r.period_type='QUARTER' AND r.period_no=$3
    ),'NOT_STARTED')
    ELSE COALESCE((
      SELECT r.status FROM reports r
      WHERE r.owner_department_id=d.id AND r.report_year=$1
        AND r.period_type='MONTH' AND r.period_no=$2
    ),'NOT_STARTED') END AS status,
    CASE WHEN EXISTS (
      SELECT 1 FROM effective_indicators i
      WHERE i.owner_department_id=d.id AND i.period_type='QUARTER'
    ) THEN 'QUARTER' ELSE 'MONTH' END AS progress_period_type,
    CASE WHEN EXISTS (
      SELECT 1 FROM effective_indicators i
      WHERE i.owner_department_id=d.id AND i.period_type='QUARTER'
    ) THEN $3 ELSE $2 END AS progress_period_no
  FROM departments d
  WHERE d.is_active=TRUE
  ORDER BY d.id`,[year,month,quarter]);

  return ok(res,{year,month,quarter,departments:rows.filter(x=>canAccess(user,x.id))});
 }catch(e){return failure(res,e);}
}
