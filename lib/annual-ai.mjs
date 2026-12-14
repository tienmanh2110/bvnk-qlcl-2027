import {sql} from './db.mjs';
import {canAccess} from './auth.mjs';
import {err} from './http.mjs';

const text = value => String(value ?? '').trim();
const missing = value => !text(value) || ['—','-','–','N/A','null','undefined'].includes(text(value));

export async function authorizeDepartment(user, code){
  const rows=await sql('SELECT id,code,name FROM departments WHERE code=$1 AND is_active=TRUE',[text(code)]);
  const department=rows[0];
  if(!department) throw err('Không tìm thấy khoa/phòng hoặc khoa/phòng đã ngưng hoạt động',404);
  if(!canAccess(user,department.id)) throw err('Bạn không có quyền xem báo cáo của khoa/phòng này',403);
  return department;
}

export function normalizeAnnualRows(rawRows, includeMonths=true){
  if(!Array.isArray(rawRows)) throw err('Dữ liệu bảng tổng hợp không hợp lệ');
  if(rawRows.length>300) throw err('Báo cáo có quá nhiều dòng (tối đa 300 dòng)',413);
  let totalChars=0;
  const normalized=rawRows.map((row,index)=>{
    if(!Array.isArray(row)) throw err(`Dòng dữ liệu ${index+1} không hợp lệ`);
    const cells=row.slice(0,22).map(value=>text(value).slice(0,200));
    totalChars+=cells.reduce((sum,value)=>sum+value.length,0);
    if(totalChars>120000) throw err('Dữ liệu báo cáo quá lớn để xử lý',413);
    return {
      rowIndex:index,
      indicator:cells[0]||'',
      item:cells[1]||'',
      field:cells[2]||'',
      months:includeMonths?cells.slice(3,15):[],
      quarters:cells.slice(15,19),
      yearValue:cells[19]||'',
      target:cells[20]||'',
      assessment:cells[21]||''
    };
  }).filter(row=>row.indicator||row.item||row.field);
  return normalized;
}

export function rowsWithData(rows){
  return rows.filter(row=>row.months.some(v=>!missing(v))||row.quarters.some(v=>!missing(v))||!missing(row.yearValue));
}

export function isMissingAnnualValue(value){return missing(value);}

// Giá trị giao diện đang dùng định dạng Việt Nam: 5.021 = 5021; 5,83 = 5.83.
export function parseAnnualMetric(value, indicator='', field=''){
  if(missing(value))return null;
  let raw=text(value).replace(/\s/g,'').replace(/%/g,'').replace(/[−–]/g,'-');
  if(!raw)return null;
  const indicatorNo=Number((String(indicator).match(/\d+/)||[])[0]);
  const isCount=indicatorNo===1||/lượt\s*khám/i.test(field);
  if(raw.includes(',')&&raw.includes('.'))raw=raw.replace(/\./g,'').replace(',','.');
  else if(raw.includes(','))raw=raw.replace(',','.');
  else if(raw.includes('.')&&isCount)raw=raw.replace(/\./g,'');
  const number=Number(raw);
  return Number.isFinite(number)?number:null;
}

function parseTarget(target,indicator,field){
  const value=text(target);
  if(!value||/tham khảo|chưa cấu hình|không áp dụng/i.test(value))return null;
  const match=value.match(/^(≥|>=|≤|<=|=)\s*(.+)$/);
  if(match){
    const op=match[1]==='≥'?'>=':match[1]==='≤'?'<=':match[1];
    const threshold=parseAnnualMetric(match[2],indicator,field);
    return threshold===null?null:{op,min:threshold,max:null};
  }
  const range=value.match(/^(.+?)\s*[–-]\s*(.+)$/);
  if(range){
    const min=parseAnnualMetric(range[1],indicator,field),max=parseAnnualMetric(range[2],indicator,field);
    if(min!==null&&max!==null)return {op:'BETWEEN',min,max};
  }
  return null;
}

export function evaluateQuarterStatus(value,target,assessment,indicator,field){
  if(/không áp dụng/i.test(assessment))return 'KHONG_AP_DUNG';
  if(missing(value))return 'CHUA_CO_DU_LIEU';
  if(/tham khảo/i.test(assessment))return 'THAM_KHAO';
  const rule=parseTarget(target,indicator,field);
  if(!rule){
    if(/chưa cấu hình mục tiêu/i.test(assessment)||!text(target))return 'CHUA_CO_MUC_TIEU';
    return 'CHUA_DU_CO_SO';
  }
  const number=parseAnnualMetric(value,indicator,field);
  if(number===null)return 'CHUA_DU_CO_SO';
  const pass=rule.op==='>='?number>=rule.min:rule.op==='<='?number<=rule.min:rule.op==='='?Math.abs(number-rule.min)<1e-9:number>=rule.min&&number<=rule.max;
  return pass?'DAT':'CHUA_DAT';
}

export function buildAnnualAIInput(row,reportMode='annual',selectedQuarters=[]){
  const quarterData=Array.from({length:4},(_,index)=>{
    const quarter=index+1;
    const raw=row.quarters[index]||'';
    const numeric=parseAnnualMetric(raw,row.indicator,row.field);
    const previousRaw=index>0?(row.quarters[index-1]||''):'';
    const previous=parseAnnualMetric(previousRaw,row.indicator,row.field);
    const delta=numeric!==null&&previous!==null?numeric-previous:null;
    const percentChange=delta!==null&&Math.abs(previous)>1e-12?(delta/Math.abs(previous))*100:null;
    return {
      quarter,
      value:missing(raw)?null:raw,
      numericValue:numeric,
      status:evaluateQuarterStatus(raw,row.target,row.assessment,row.indicator,row.field),
      previousQuarter:index>0&&previous!==null?index:null,
      previousValue:previousRaw&&!missing(previousRaw)?previousRaw:null,
      difference:delta,
      percentChange
    };
  });
  const focus=reportMode==='quarter'?selectedQuarters: [1,2,3,4];
  return {
    rowIndex:row.rowIndex,
    indicator:row.indicator,
    departmentOrItem:row.item,
    field:row.field,
    target:row.target||'Không hiển thị mục tiêu',
    currentAutomaticAssessment:row.assessment||'Chưa có đánh giá',
    yearValue:missing(row.yearValue)?null:row.yearValue,
    quarters:quarterData,
    focusQuarters:focus,
    months:row.months.filter(v=>!missing(v)).length?row.months:null
  };
}
