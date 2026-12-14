/**
 * BVNK QLCL v2.0 — Excel import nhiều tháng trong một lần.
 * Đọc XLSX tại trình duyệt. Dữ liệu được nạp vào biểu mẫu theo tháng;
 * chỉ ghi Neon khi người dùng bấm "Lưu tất cả tháng" hoặc lưu/gửi tháng hiện tại.
 */
import {zipXml, escapeXml, stylesXml} from './xlsx_export.js';

const MARK_MONTH = 'BVNKQLCL_IMPORT_V1';
const MARK_YEAR = 'BVNKQLCL_IMPORT_YEAR_V1';
const dec = new TextDecoder('utf-8');
const MAX_FILE = 8 * 1024 * 1024;
const MAX_UNCOMPRESSED = 24 * 1024 * 1024;
const sel = id => document.getElementById(id);
const canon = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const getInputs = () => [...document.querySelectorAll('#entryContent input[data-field]:not([data-calculated])')];
const keyOf = (indicator,item,field) => `${indicator}:${item}:${field}`;
const noteKeyOf = (indicator,item) => `${indicator}:${item}`;

function col(index) {
  let s = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}

function excelCell(row, col0, value, style = 4) {
  if (value === null || value === undefined || value === '') return '';
  const ref = `${col(col0 + 1)}${row}`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function workbookParts(sheetXml, sheetName) {
  const book = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  return {
    '[Content_Types].xml': types,
    '_rels/.rels': rootRels,
    'xl/workbook.xml': book,
    'xl/_rels/workbook.xml.rels': rels,
    'xl/worksheets/sheet1.xml': sheetXml,
    'xl/styles.xml': stylesXml
  };
}

function catalogInputRows(context) {
  const catalog = context.catalog();
  if (!catalog) throw Error('Chưa tải xong danh mục chỉ số.');
  const selection = context.selection();
  const indicators = catalog.indicators.filter(i => i.department_code === selection.department_code && i.period_type === 'MONTH');
  const rows = [];
  for (const indicator of indicators) {
    const its = catalog.items.filter(x => String(x.indicator_id) === String(indicator.id));
    const fs = catalog.fields.filter(x => String(x.indicator_id) === String(indicator.id) && x.value_source === 'INPUT');
    for (const item of its) {
      for (const field of fs) {
        rows.push({
          indicatorId: Number(indicator.id), itemId: Number(item.id), fieldId: Number(field.id),
          indicatorLabel: `Chỉ số ${indicator.code} - ${indicator.title}`,
          itemLabel: item.label, fieldLabel: field.label, type: field.data_type,
          indicator, item, field
        });
      }
    }
  }
  if (!rows.length) throw Error('Khoa/phòng chưa có chỉ số báo cáo hằng tháng trong năm đã chọn.');
  return rows;
}

/** Tạo mẫu nhập cả năm: 12 cột tháng + 12 cột ghi chú tháng; chỉ số YEAR được tách riêng. */
export function templateYearBlob(context, records) {
  const {year, departmentCode, departmentName} = context;
  const last = records.length + 5;
  const headers = [
    'Chỉ số', 'Đơn vị / Hạng mục', 'Trường dữ liệu',
    ...Array.from({length:12}, (_,i) => `Tháng ${i + 1}`),
    ...Array.from({length:12}, (_,i) => `Ghi chú tháng ${i + 1}`),
    'indicator_id', 'item_id', 'field_id'
  ];
  const data = records.map((r,i) => {
    const n = i + 6;
    const values = [r.indicatorLabel, r.itemLabel, r.fieldLabel];
    const monthValues = Array.from({length:12}, (_,m) => r.monthValues?.[m] ?? '');
    const monthNotes = Array.from({length:12}, (_,m) => r.monthNotes?.[m] ?? '');
    values.push(...monthValues, ...monthNotes);
    values.push(r.indicatorId, r.itemId, r.fieldId);
    const cells = values.map((v,j) => {
      let style = j === 0 ? (i % 2 ? 5 : 10) : (i % 2 ? 5 : 4);
      // Giá trị số: chỉ số 1 là số nguyên; các chỉ số số học khác hiển thị 2 chữ số thập phân.
      if (j >= 3 && j < 15 && v !== '' && v !== null && v !== undefined && r.type !== 'TEXT') {
        style = Number(r.indicator?.code) === 1 ? 6 : 7;
      }
      return excelCell(n,j,v,style);
    }).join('');
    return `<row r="${n}" ht="25" customHeight="1">${cells}</row>`;
  }).join('');
  const header = headers.map((v,j) => excelCell(5,j,v,3)).join('');
  const cols = headers.map((_,i) => {
    let width = i === 0 ? 50 : i === 1 ? 28 : i === 2 ? 24 : i < 15 ? 14 : i < 27 ? 28 : 16;
    const hidden = i >= 27 ? ' hidden="1"' : '';
    return `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"${hidden}/>`;
  }).join('');
  const title = `BỆNH VIỆN NGOẠI KHOA 115 NGHỆ AN — PHIẾU NHẬP SỐ LIỆU CẢ NĂM ${year}`;
  const meta = `Đơn vị phụ trách: ${departmentName}  |  Mã đơn vị: ${departmentCode}  |  Năm báo cáo: ${year}`;
  const hint = 'Số liệu đã lưu của 12 tháng được điền sẵn. Sửa ô nào thì cập nhật ô đó khi import; ô trống được bỏ qua, không xóa dữ liệu cũ; số 0 vẫn được nhập. Không sửa tên dòng, mã ẩn, khoa/phòng hoặc năm. Chỉ số báo cáo theo năm (ví dụ chỉ số 11) nhập riêng theo chu kỳ năm.';
  // autoFilter phải đứng trước mergeCells để Excel không Repair và xóa dữ liệu sheet.
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
   <dimension ref="A1:AD${last}"/>
   <sheetViews><sheetView workbookViewId="0"><pane xSplit="3" ySplit="5" topLeftCell="D6" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D6" sqref="D6"/></sheetView></sheetViews>
   <sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>
    <row r="1" ht="34" customHeight="1">${excelCell(1,0,title,1)}</row>
    <row r="2" ht="24" customHeight="1">${excelCell(2,0,meta,2)}</row>
    <row r="3" ht="42" customHeight="1">${excelCell(3,0,hint,2)}</row>
    <row r="4" ht="24" customHeight="1">${[MARK_YEAR,departmentCode,Number(year),'YEAR_MONTHS'].map((v,j)=>excelCell(4,j,v,4)).join('')}</row>
    <row r="5" ht="42" customHeight="1">${header}</row>
    ${data}
   </sheetData>
   <autoFilter ref="A5:AA${Math.max(5,last)}"/>
   <mergeCells count="3"><mergeCell ref="A1:AD1"/><mergeCell ref="A2:AD2"/><mergeCell ref="A3:AD3"/></mergeCells>
   <pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  </worksheet>`;
  return zipXml(workbookParts(sheet, `Nhập năm ${year}`));
}

/** Minimal OOXML ZIP reader, native DecompressionStream, no CDN dependency. */
export async function readXlsx(file) {
  if (file.size > MAX_FILE) throw Error('File Excel vượt quá 8 MB. Hãy dùng biểu mẫu của hệ thống.');
  const b = new Uint8Array(await file.arrayBuffer());
  const v = new DataView(b.buffer,b.byteOffset,b.byteLength);
  const u16 = p => v.getUint16(p,true), u32 = p => v.getUint32(p,true);
  let end = -1;
  for (let i=b.length-22; i>=Math.max(0,b.length-65557); i--) { if (u32(i)===0x06054b50) { end=i; break; } }
  if (end < 0) throw Error('File không phải định dạng XLSX hợp lệ.');
  const total = u16(end+10), start = u32(end+16);
  if (total > 3000) throw Error('File chứa quá nhiều thành phần để xử lý.');
  let pos=start, unpacked=0;
  const zip = new Map();
  for (let i=0;i<total;i++) {
    if (pos+46>b.length || u32(pos)!==0x02014b50) throw Error('Cấu trúc file Excel bị lỗi.');
    const method=u16(pos+10), size=u32(pos+20), inflated=u32(pos+24), nameLen=u16(pos+28), extra=u16(pos+30), comment=u16(pos+32), local=u32(pos+42);
    const name=dec.decode(b.subarray(pos+46,pos+46+nameLen));
    pos+=46+nameLen+extra+comment;
    unpacked+=inflated;
    if (unpacked>MAX_UNCOMPRESSED) throw Error('File Excel sau giải nén quá lớn.');
    if (!/^(xl\/worksheets\/sheet\d+\.xml|xl\/sharedStrings\.xml)$/i.test(name)) continue;
    if (local+30>b.length || u32(local)!==0x04034b50) throw Error('Tệp XLSX bị hỏng.');
    const dataStart=local+30+u16(local+26)+u16(local+28);
    if (dataStart+size>b.length) throw Error('Dữ liệu XLSX không đầy đủ.');
    let bytes=b.subarray(dataStart,dataStart+size);
    if (method===8) {
      if (typeof DecompressionStream!=='function') throw Error('Trình duyệt không hỗ trợ mở XLSX. Hãy cập nhật Chrome/Edge.');
      try { bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
      catch { throw Error('Không thể giải nén XLSX. Hãy lưu tệp lại bằng Excel rồi thử lại.'); }
    } else if (method!==0) throw Error('File sử dụng định dạng nén XLSX không được hỗ trợ.');
    if (bytes.length!==inflated) throw Error('Kích thước thành phần XLSX không khớp.');
    zip.set(name,dec.decode(bytes));
  }
  const xml=zip.get('xl/worksheets/sheet1.xml');
  if (!xml) throw Error('Không tìm thấy trang tính đầu tiên trong file.');
  const parse=text=>{const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.querySelector('parsererror'))throw Error('File Excel có nội dung XML không hợp lệ.');return doc;};
  const shared=[];
  if (zip.has('xl/sharedStrings.xml')) {
    const doc=parse(zip.get('xl/sharedStrings.xml'));
    for (const si of doc.getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map(t=>t.textContent).join(''));
  }
  const doc=parse(xml), cells=new Map();
  for (const cell of doc.getElementsByTagName('c')) {
    const addr=cell.getAttribute('r'); if (!addr) continue;
    const type=cell.getAttribute('t'), formula=cell.getElementsByTagName('f').length>0;
    const valueNode=cell.getElementsByTagName('v')[0]; let value='';
    if (type==='inlineStr') value=[...cell.getElementsByTagName('t')].map(t=>t.textContent).join('');
    else if (type==='s') value=shared[Number(valueNode?.textContent)||0]??'';
    else if (type==='str') value=valueNode?.textContent||'';
    else if (type==='b') value=valueNode?.textContent==='1';
    else if (valueNode) value=Number(valueNode.textContent);
    if (formula || value!=='' && value!==null) cells.set(addr,{value,formula});
  }
  return {cells};
}

const cv=(sheet,ref)=>sheet.cells.get(ref)?.value??'';
function parseNumber(value) {
  if (typeof value==='number') {
    if (!Number.isFinite(value)) return null;
    return Number(value.toFixed(6)).toString();
  }
  const text=String(value??'').trim().replace(/\s|\u00a0/g,'');
  if (!text) return '';
  let normalized;
  if (/^[-+]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text)) normalized=text.replace(/\./g,'').replace(',','.');
  else if (/^[-+]?(?:\d+\.?\d*|\.\d+|\d+,\d+)$/.test(text)) normalized=text.replace(',','.');
  else return null;
  const number=Number(normalized);
  return Number.isFinite(number)?Number(number.toFixed(6)).toString():null;
}
function inputMapFromCatalog(context) {
  const rows=catalogInputRows(context), map=new Map();
  for (const row of rows) map.set(keyOf(row.indicatorId,row.itemId,row.fieldId),row);
  return map;
}
function expectInputMap(context) {
  const inputs=getInputs(), byId=new Map();
  const catalog=context.catalog();
  if (!catalog) throw Error('Chưa tải xong danh mục chỉ số.');
  for (const node of inputs) {
    const key=keyOf(node.dataset.indicator,node.dataset.item,node.dataset.field);
    const indicator=catalog.indicators.find(i=>String(i.id)===node.dataset.indicator);
    const item=catalog.items.find(i=>String(i.id)===node.dataset.item);
    const field=catalog.fields.find(f=>String(f.id)===node.dataset.field);
    if (indicator&&item&&field) byId.set(key,{node,indicator,item,field});
  }
  return byId;
}
function legacyIndex(map) {
  const keyed=new Map();
  for (const v of map.values()) {
    const key=`${v.indicator.code}:${canon(v.item.label)}:${canon(v.field.label)}`;
    if (keyed.has(key)) throw Error('Tên dòng chỉ số trùng nhau, không thể import từ file Tổng hợp năm. Hãy dùng mẫu Excel năm mới.');
    keyed.set(key,v);
  }
  return keyed;
}

/** Đọc file mẫu cả năm, xác thực mã ẩn và tách số liệu theo 12 tháng. */
function decodeYearFile(sheet, selection, map) {
  if (cv(sheet,'A4')!==MARK_YEAR) throw Error('Không đúng mẫu Excel nhập cả năm.');
  if (String(cv(sheet,'B4'))!==String(selection.department_code) || Number(cv(sheet,'C4'))!==Number(selection.year) || cv(sheet,'D4')!=='YEAR_MONTHS') {
    throw Error('File Excel không thuộc đúng khoa/phòng hoặc năm đang chọn. Hãy tải lại mẫu của năm hiện tại.');
  }
  const expected=['Chỉ số','Đơn vị / Hạng mục','Trường dữ liệu'];
  if (expected.some((v,i)=>canon(cv(sheet,`${col(i+1)}5`))!==canon(v))) throw Error('Tiêu đề cột trong mẫu Excel đã bị thay đổi.');
  for (let m=1;m<=12;m++) {
    if (canon(cv(sheet,`${col(m+3)}5`))!==canon(`Tháng ${m}`)) throw Error(`Thiếu hoặc sai cột Tháng ${m}.`);
    if (canon(cv(sheet,`${col(m+15)}5`))!==canon(`Ghi chú tháng ${m}`)) throw Error(`Thiếu hoặc sai cột Ghi chú tháng ${m}.`);
  }
  if (canon(cv(sheet,'AB5'))!=='indicator id' || canon(cv(sheet,'AC5'))!=='item id' || canon(cv(sheet,'AD5'))!=='field id') throw Error('Các cột mã định danh của mẫu đã bị thay đổi.');

  const rowNums=[...sheet.cells.keys()].map(a=>Number(a.match(/\d+$/)?.[0]||0));
  const max=Math.max(5,...rowNums);
  if (max>2005) throw Error('File có quá nhiều dòng dữ liệu. Hãy dùng lại mẫu Excel hệ thống.');
  const months=new Map(Array.from({length:12},(_,i)=>[i+1,{month:i+1,entries:[],notes:[]} ]));
  const seen=new Set(), noteValues=new Map(), errors=[];
  let recognized=0;
  for (let n=6;n<=max;n++) {
    const ids=['AB','AC','AD'].map(c=>cv(sheet,`${c}${n}`));
    const hasIds=ids.some(v=>v!==''&&v!==null&&v!==undefined);
    let hasContent=false;
    for (let m=1;m<=12;m++) {
      if (cv(sheet,`${col(m+3)}${n}`)!=='' || cv(sheet,`${col(m+15)}${n}`)!=='') hasContent=true;
    }
    if (!hasIds&&!hasContent) continue;
    if (!hasIds) { errors.push(`Dòng ${n}: thiếu mã định danh ẩn.`); continue; }
    const key=ids.map(v=>String(v)).join(':');
    const row=map.get(key);
    if (!row) { errors.push(`Dòng ${n}: mã chỉ số/hạng mục/trường không thuộc biểu mẫu.`); continue; }
    if (seen.has(key)) { errors.push(`Dòng ${n}: bị trùng dòng dữ liệu.`); continue; }
    seen.add(key);
    if (canon(cv(sheet,`A${n}`))!==canon(row.indicatorLabel) || canon(cv(sheet,`B${n}`))!==canon(row.itemLabel) || canon(cv(sheet,`C${n}`))!==canon(row.fieldLabel)) {
      errors.push(`Dòng ${n}: tên chỉ số/hạng mục/trường không khớp với mã.`); continue;
    }
    for (let m=1;m<=12;m++) {
      const valueRef=`${col(m+3)}${n}`, noteRef=`${col(m+15)}${n}`;
      const valueCell=sheet.cells.get(valueRef), noteCell=sheet.cells.get(noteRef);
      const raw=cv(sheet,valueRef), rawNote=cv(sheet,noteRef);
      if (valueCell?.formula) { errors.push(`Dòng ${n}, tháng ${m}: không cho phép công thức trong ô giá trị.`); continue; }
      if (noteCell?.formula) { errors.push(`Dòng ${n}, ghi chú tháng ${m}: không cho phép công thức.`); continue; }
      if (raw!=='' && String(raw).trim()!=='' && raw!=='—') {
        const value=row.field.data_type==='TEXT'?String(raw):parseNumber(raw);
        if (value===null || value===undefined || value==='NaN') { errors.push(`Dòng ${n}, tháng ${m}: giá trị không hợp lệ (${String(raw).slice(0,24)}).`); continue; }
        if (row.field.data_type==='TEXT' && value.length>2000) { errors.push(`Dòng ${n}, tháng ${m}: nội dung vượt quá 2.000 ký tự.`); continue; }
        months.get(m).entries.push({indicator_id:row.indicatorId,item_id:row.itemId,field_id:row.fieldId,value:String(value)});
        recognized++;
      }
      if (rawNote!=='' && String(rawNote).trim()!=='' && rawNote!=='—') {
        const note=String(rawNote).trim();
        if (note.length>2000) { errors.push(`Dòng ${n}, ghi chú tháng ${m}: vượt quá 2.000 ký tự.`); continue; }
        const nk=`${m}:${row.indicatorId}:${row.itemId}`;
        const previous=noteValues.get(nk);
        if (previous!==undefined && previous!==note) { errors.push(`Dòng ${n}, tháng ${m}: ghi chú của cùng hạng mục bị nhập khác nhau ở nhiều dòng.`); continue; }
        if (previous===undefined && note) noteValues.set(nk,note);
      }
    }
  }
  for (const [key,text] of noteValues) {
    const [month,indicator_id,item_id]=key.split(':').map(Number);
    months.get(month).notes.push({indicator_id,item_id,text});
  }
  if (errors.length) throw Error(errors.slice(0,5).join('\n')+(errors.length>5?`\n... và ${errors.length-5} lỗi khác.`:''));
  const active=[...months.values()].filter(m=>m.entries.length||m.notes.length);
  if (!active.length) throw Error(`Không tìm thấy số liệu ở 12 tháng của năm ${selection.year}. Các ô trống được bỏ qua.`);
  return {months:active,recognized};
}

/** Hỗ trợ tiếp tục dùng các mẫu nhập tháng và file Tổng hợp năm đã tải trước đây. */
function decodeLegacyFile(sheet,context,map) {
  const {year,month,departmentCode,departmentName}=context;
  const result=[],seen=new Set(),errors=[];
  const template=cv(sheet,'A4')===MARK_MONTH;
  let max=0;
  if (template) {
    if (String(cv(sheet,'B4'))!==String(departmentCode)||Number(cv(sheet,'C4'))!==year||Number(cv(sheet,'D4'))!==month||cv(sheet,'E4')!=='MONTH') throw Error(`File Excel không thuộc đúng khoa/phòng hoặc tháng ${month}/${year} đang chọn. Hãy tải đúng mẫu.`);
    if (canon(cv(sheet,'D5'))!==canon(`Giá trị tháng ${month}`)) throw Error('Cột dữ liệu trong mẫu không đúng.');
    const rows=[...sheet.cells.keys()].map(a=>Number(a.match(/\d+$/)?.[0]||0)); max=Math.max(5,...rows);
    for (let n=6;n<=Math.min(max,2000);n++) {
      const [i,j,k]=['F','G','H'].map(c=>cv(sheet,`${c}${n}`));
      const raw=cv(sheet,`D${n}`),note=cv(sheet,`E${n}`);
      if (raw===''&&note==='') continue;
      const key=`${i}:${j}:${k}`,v=map.get(key);
      if (!v) { errors.push(`Dòng ${n}: mã chỉ số/hạng mục/trường không thuộc biểu mẫu.`); continue; }
      if (canon(cv(sheet,`A${n}`))!==canon(`Chỉ số ${v.indicator.code} - ${v.indicator.title}`)||canon(cv(sheet,`B${n}`))!==canon(v.item.label)||canon(cv(sheet,`C${n}`))!==canon(v.field.label)) { errors.push(`Dòng ${n}: tên chỉ số/hạng mục/trường không khớp.`); continue; }
      if (seen.has(key)) { errors.push(`Dòng ${n}: bị trùng dòng dữ liệu.`); continue; }
      seen.add(key); result.push({v,raw,note,line:n,key,sheet});
    }
  } else {
    const header=['Chỉ số','Khoa / Hạng mục','Trường dữ liệu'];
    if (header.some((text,i)=>canon(cv(sheet,`${col(i+1)}5`))!==canon(text))) throw Error('Không đúng mẫu Excel. Hãy dùng "Tải Excel mẫu năm" hoặc file Xuất Excel ở trang Tổng hợp năm.');
    const top=String(cv(sheet,'A1'))+' '+String(cv(sheet,'A2'));
    if (!new RegExp('\\b'+year+'\\b').test(top)) throw Error(`File tổng hợp không đúng năm ${year}.`);
    if (!canon(top).includes(canon(departmentName))) throw Error('File tổng hợp không đúng đơn vị phụ trách đang chọn.');
    const letter=col(month+3);
    if (canon(cv(sheet,`${letter}5`))!==canon(`Tháng ${month}`)) throw Error(`Không tìm thấy cột tháng ${month} trong file tổng hợp.`);
    const idx=legacyIndex(map);
    const rows=[...sheet.cells.keys()].map(a=>Number(a.match(/\d+$/)?.[0]||0)); max=Math.max(5,...rows);
    for (let n=6;n<=Math.min(max,2000);n++) {
      const raw=cv(sheet,`${letter}${n}`); if (raw===''||raw==='—') continue;
      const match=String(cv(sheet,`A${n}`)).match(/chỉ\s*số\s*(\d+)/i);
      const key=`${match?.[1]||''}:${canon(cv(sheet,`B${n}`))}:${canon(cv(sheet,`C${n}`))}`;
      const v=idx.get(key);
      if (!v) { errors.push(`Dòng ${n}: không tìm thấy chỉ số/hạng mục/trường phù hợp.`); continue; }
      const id=keyOf(v.indicator.id,v.item.id,v.field.id);
      if (seen.has(id)) { errors.push(`Dòng ${n}: trùng dữ liệu.`); continue; }
      seen.add(id); result.push({v,raw,note:'',line:n,key:id,sheet});
    }
  }
  if (errors.length) throw Error(errors.slice(0,4).join('\n')+(errors.length>4?`\n... và ${errors.length-4} dòng không hợp lệ.`:''));
  if (!result.length) throw Error(`Không thấy số liệu cần nhập cho tháng ${month}/${year}.`);
  const pending=[],duplicates=[]; let unchanged=0;
  for (const r of result) {
    if (r.raw!==''&&r.raw!=='—') {
      const ref=`${template?'D':col(month+3)}${r.line}`;
      if (r.sheet.cells.get(ref)?.formula) throw Error(`Dòng ${r.line}: không cho phép công thức tại ô giá trị. Hãy dán giá trị.`);
      const value=r.v.field.data_type==='TEXT'?String(r.raw):parseNumber(r.raw);
      if (value===null||value===undefined||value==='NaN') throw Error(`Dòng ${r.line}: giá trị không hợp lệ (${String(r.raw).slice(0,24)}).`);
      if (value!==''&&String(r.v.node.value)!==String(value)) {
        if (r.v.node.value.trim()!=='') duplicates.push(r);
        pending.push({node:r.v.node,value,line:r.line});
      } else unchanged++;
    }
    if (template&&r.note!==''&&r.note!==null) {
      const noteNode=[...document.querySelectorAll('#entryContent input[data-note-item]')].find(n=>n.dataset.noteItem===String(r.v.item.id)&&n.dataset.noteIndicator===String(r.v.indicator.id));
      if (noteNode&&noteNode.value!==String(r.note)) pending.push({node:noteNode,value:String(r.note),line:r.line});
    }
  }
  if (!pending.length) throw Error('Các giá trị trong Excel đã trùng với dữ liệu trên màn hình; không có gì cần cập nhật.');
  return {pending,duplicates,unchanged,recognized:result.length,format:template?'Mẫu nhập tháng cũ':'Bảng Tổng hợp năm'};
}

function sameValue(a,b,type) {
  if (a===null||a===undefined||String(a).trim()==='') return false;
  if (type==='TEXT') return String(a)===String(b);
  const na=Number(a),nb=Number(b);
  return Number.isFinite(na)&&Number.isFinite(nb)&&na===nb;
}
async function buildYearPreview(parsed,selection,context,map) {
  const ready=[],blocked=[];
  let newCount=0,overwriteCount=0,unchanged=0;
  const currentReports=await Promise.all(parsed.months.map(m=>context.getMonthReport(selection.year,m.month,selection.department_code)));
  for (let index=0;index<parsed.months.length;index++) {
    const monthData=parsed.months[index];
    const current=currentReports[index];
    const values=new Map((current.values||[]).map(v=>[keyOf(v.indicator_id,v.item_id,v.field_id),v.value_number??v.value_text??'']));
    const notes=new Map((current.notes||[]).map(n=>[noteKeyOf(n.indicator_id,n.item_id),n.note_text]));
    const entries=[];
    for (const entry of monthData.entries) {
      const k=keyOf(entry.indicator_id,entry.item_id,entry.field_id), row=map.get(k), old=values.get(k);
      if (sameValue(old,entry.value,row?.field.data_type)) { unchanged++; continue; }
      if (old!==undefined&&old!==null&&String(old).trim()!=='') overwriteCount++; else newCount++;
      entries.push(entry);
    }
    const nextNotes=[];
    for (const note of monthData.notes) {
      const k=noteKeyOf(note.indicator_id,note.item_id),old=notes.get(k);
      if (old!==undefined&&String(old)===String(note.text)) { unchanged++; continue; }
      if (old!==undefined&&String(old).trim()!=='') overwriteCount++; else newCount++;
      nextNotes.push(note);
    }
    const hasChanges=entries.length||nextNotes.length;
    if (hasChanges&&['SUBMITTED','APPROVED'].includes(current.report?.status)) { blocked.push(monthData.month); continue; }
    if (hasChanges) ready.push({month:monthData.month,entries,notes:nextNotes});
  }
  if (blocked.length) throw Error(`Tháng ${blocked.join(', ')} đã gửi hoặc đã duyệt và có dữ liệu cần thay đổi. Quản lý phải mở lại các tháng này trước khi lưu import.`);
  if (!ready.length) throw Error('Số liệu trong file đều trống hoặc đã giống dữ liệu trên hệ thống. Không có gì cần cập nhật.');
  return {months:ready,newCount,overwriteCount,unchanged};
}

let staged = null;
function stagedMonthKey(selection) { return staged&&staged.year===Number(selection.year)&&staged.department_code===selection.department_code ? Number(selection.month) : null; }
function captureCurrentMonth(context) {
  if (!staged) return;
  const selection=context.selection(),month=stagedMonthKey(selection);
  if (!month) return;
  const monthData=staged.months.get(month);
  if (!monthData) return;
  const entries=new Map(monthData.entries.map(entry=>[keyOf(entry.indicator_id,entry.item_id,entry.field_id),entry]));
  for (const node of getInputs()) {
    const key=keyOf(node.dataset.indicator,node.dataset.item,node.dataset.field);
    if (!entries.has(key)) continue; // Chỉ đồng bộ các ô đã import từ file.
    const value=String(context.getInputValue?context.getInputValue(node):node.value).trim();
    if (!value) { entries.delete(key); continue; } // Ô trống không xóa dữ liệu đã có trên Neon.
    entries.set(key,{indicator_id:Number(node.dataset.indicator),item_id:Number(node.dataset.item),field_id:Number(node.dataset.field),value});
  }
  monthData.entries=[...entries.values()];
  const notes=new Map(monthData.notes.map(note=>[noteKeyOf(note.indicator_id,note.item_id),note]));
  for (const node of document.querySelectorAll('#entryContent input[data-note-item]')) {
    const key=noteKeyOf(node.dataset.noteIndicator,node.dataset.noteItem);
    if (!notes.has(key)) continue;
    const text=node.value.trim();
    if (!text) { notes.delete(key); continue; }
    notes.set(key,{indicator_id:Number(node.dataset.noteIndicator),item_id:Number(node.dataset.noteItem),text});
  }
  monthData.notes=[...notes.values()];
  if (!monthData.entries.length&&!monthData.notes.length) staged.months.delete(month);
  if (!staged.months.size) staged=null;
}
function applyStaged(context) {
  if (!staged) return;
  const selection=context.selection(),month=stagedMonthKey(selection);
  if (!month) return;
  const monthData=staged.months.get(month);
  if (!monthData) return;
  const inputs=new Map(getInputs().map(node=>[keyOf(node.dataset.indicator,node.dataset.item,node.dataset.field),node]));
  for (const entry of monthData.entries) {
    const node=inputs.get(keyOf(entry.indicator_id,entry.item_id,entry.field_id));
    if (node&&!node.disabled) { if(context.setInputValue) context.setInputValue(node,entry.value); else node.value=String(entry.value); }
  }
  for (const note of monthData.notes) {
    const node=[...document.querySelectorAll('#entryContent input[data-note-item]')].find(x=>x.dataset.noteItem===String(note.item_id)&&x.dataset.noteIndicator===String(note.indicator_id));
    if (node&&!node.disabled) node.value=String(note.text);
  }
  context.refresh();
  context.updateCounter();
}
/** Lấy dữ liệu đã lưu của 12 tháng để điền sẵn vào mẫu Excel năm. */
async function addExistingYearData(context, selection, rows) {
  const reports = await Promise.all(Array.from({length:12}, (_,i) =>
    context.getMonthReport(selection.year, i + 1, selection.department_code)
  ));
  const valueMaps = reports.map(report => new Map((report?.values || []).map(v => [
    keyOf(v.indicator_id, v.item_id, v.field_id), v.value_number ?? v.value_text ?? ''
  ])));
  const noteMaps = reports.map(report => new Map((report?.notes || []).map(n => [
    noteKeyOf(n.indicator_id, n.item_id), n.note_text ?? ''
  ])));
  const writtenNotes = new Set();

  return rows.map(row => {
    const valueKey = keyOf(row.indicatorId, row.itemId, row.fieldId);
    const noteKey = noteKeyOf(row.indicatorId, row.itemId);
    const monthValues = valueMaps.map(values => {
      const raw = values.get(valueKey);
      if (raw === undefined || raw === null || String(raw).trim() === '') return '';
      if (row.type === 'TEXT') return String(raw);
      const number = Number(raw);
      return Number.isFinite(number) ? number : String(raw);
    });
    // Ghi chú thuộc về hạng mục, không thuộc riêng một trường; chỉ đặt ở dòng đầu tiên để tránh lặp.
    const monthNotes = noteMaps.map((notes, index) => {
      const raw = notes.get(noteKey);
      if (raw === undefined || raw === null || String(raw).trim() === '') return '';
      const marker = `${index + 1}:${noteKey}`;
      if (writtenNotes.has(marker)) return '';
      writtenNotes.add(marker);
      return String(raw);
    });
    return {...row, monthValues, monthNotes};
  });
}

function downloadBlob(blob,name) {
  const href=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=href;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
}

/** Initialize once after app markup exists. */
export function initEntryExcelImport(context) {
  window.__qlclExcelContext=context;
  const root=sel('entryExcelToolbar');
  if (!root||root.dataset.initialized) return () => {};
  root.dataset.initialized='1';
  const down=sel('downloadEntryExcel'),up=sel('importEntryExcel'),fileInput=sel('entryExcelFile'),hint=sel('entryExcelHint'),saveAll=sel('saveImportedMonths');

  const refresh=()=>{
    const selection=context.selection();
    const monthly=selection.period_type==='MONTH';
    if(selection.period_type==='QUARTER'){root.hidden=true;saveAll.hidden=true;saveAll.disabled=true;return;}
    let rows=0;
    if(monthly){try{rows=catalogInputRows(context).length;}catch{rows=0;}}
    const locked=!!document.querySelector('#entryContent input[data-field]:disabled');
    down.disabled=!monthly||!rows;
    // Cho phép tải/import mẫu cả năm dù tháng đang xem bị khóa; parser kiểm tra từng tháng có dữ liệu.
    up.disabled=!monthly||!rows;
    if (staged&&staged.year===Number(selection.year)&&staged.department_code===selection.department_code) {
      const months=[...staged.months.keys()].sort((a,b)=>a-b);
      saveAll.hidden=!months.length;
      saveAll.disabled=!months.length;
      saveAll.textContent=`Lưu tất cả tháng (${months.length})`;
      hint.textContent=`Đã nạp dữ liệu tháng ${months.join(', ')}. Đang xem tháng ${selection.month}; bấm "Lưu tất cả tháng" để lưu thành bản nháp.`;
    } else {
      saveAll.hidden=true;saveAll.disabled=true;
      hint.textContent=!monthly?'Import nhiều tháng chỉ hỗ trợ chỉ số chu kỳ Hằng tháng; chỉ số chu kỳ Theo năm nhập riêng.':locked?'Tháng đang xem đã gửi/duyệt; có thể import các tháng khác chưa khóa.':'Tải một mẫu Excel cho cả năm, nhập tháng nào thì điền tháng đó. Ô trống được bỏ qua; số 0 vẫn được nhập.';
    }
    root.hidden=false;
    applyStaged(context);
  };

  down.addEventListener('click',async()=>{
    down.disabled=true;
    try {
      const selection=context.selection();
      if (selection.period_type!=='MONTH') throw Error('Hãy chọn chu kỳ Hằng tháng để tải mẫu 12 tháng.');
      if (staged) throw Error('Đang có dữ liệu Excel chưa lưu. Hãy lưu tất cả tháng trước khi tải mẫu mới.');
      const rows=catalogInputRows(context);
      const departmentName=context.catalog().departments.find(d=>d.code===selection.department_code)?.name||selection.department_code;
      // Đọc báo cáo hiện có của từng tháng; tháng chưa nhập sẽ để trống trong file.
      const rowsWithData=await addExistingYearData(context,selection,rows);
      if (JSON.stringify(context.selection())!==JSON.stringify(selection)) throw Error('Bạn đã thay đổi năm/tháng/khoa trong lúc tải mẫu. Hãy tải lại mẫu theo lựa chọn hiện tại.');
      const blob=templateYearBlob({year:selection.year,departmentCode:selection.department_code,departmentName},rowsWithData);
      downloadBlob(blob,`BVNK_QLCL_MAU_NAM_${selection.department_code}_${selection.year}.xlsx`);
      context.notify(`Đã tải mẫu Excel cả năm ${selection.year} cho ${departmentName}, kèm số liệu đã lưu của các tháng.`);
    } catch(e) { context.notify(e.message,true); }
    finally { refresh(); }
  });

  up.addEventListener('click',()=>{fileInput.value='';fileInput.click();});
  fileInput.addEventListener('change',async()=>{
    const file=fileInput.files?.[0]; if (!file) return;
    const selectionBefore=JSON.stringify(context.selection());
    up.disabled=true;
    try {
      if (!/\.xlsx$/i.test(file.name)) throw Error('Chỉ hỗ trợ file .xlsx, không hỗ trợ .xls hoặc .csv.');
      const selection=context.selection();
      if (selection.period_type!=='MONTH') throw Error('Chọn chu kỳ Hằng tháng để import mẫu Excel 12 tháng.');
      if (staged) throw Error('Đang có dữ liệu Excel chưa lưu. Hãy bấm "Lưu tất cả tháng" trước khi import file khác.');
      const sheet=await readXlsx(file);
      if (JSON.stringify(context.selection())!==selectionBefore) throw Error('Bạn đã thay đổi năm/tháng/khoa trong lúc đọc file. Hãy chọn lại và import lại.');
      const departmentName=context.catalog().departments.find(d=>d.code===selection.department_code)?.name||selection.department_code;
      if (cv(sheet,'A4')===MARK_YEAR) {
        const map=inputMapFromCatalog(context);
        const parsed=decodeYearFile(sheet,selection,map);
        const preview=await buildYearPreview(parsed,selection,context,map);
        if (JSON.stringify(context.selection())!==selectionBefore) throw Error('Đã thay đổi kỳ báo cáo trong lúc kiểm tra file. Vui lòng import lại.');
        const months=preview.months.map(m=>m.month).sort((a,b)=>a-b);
        const values=preview.months.reduce((sum,m)=>sum+m.entries.length,0);
        const notes=preview.months.reduce((sum,m)=>sum+m.notes.length,0);
        const message=`File: ${file.name}\nKhoa/phòng: ${departmentName}\nNăm: ${selection.year}\nTháng có dữ liệu cần cập nhật: ${months.join(', ')}\nSố ô giá trị: ${values}\nSố ghi chú: ${notes}\nDữ liệu mới: ${preview.newCount}\nDữ liệu sẽ thay thế: ${preview.overwriteCount}\nKhông thay đổi: ${preview.unchanged}\n\nSau khi xác nhận, dữ liệu được nạp vào biểu mẫu từng tháng nhưng CHƯA ghi Neon. Bấm "Lưu tất cả tháng" để lưu các tháng thành bản nháp. Tiếp tục?`;
        if (!window.confirm(message)) return;
        staged={year:Number(selection.year),department_code:selection.department_code,months:new Map(preview.months.map(m=>[m.month,m]))};
        const first=months[0];
        await context.selectMonth(first);
        refresh();
        context.notify(`Đã nạp ${values} ô và ${notes} ghi chú ở ${months.length} tháng. Dữ liệu chưa lưu vào hệ thống.`);
      } else {
        if (document.querySelector('#entryContent input[data-field]:disabled')) throw Error('Báo cáo tháng đang gửi/duyệt. Cần mở lại báo cáo trước khi import mẫu tháng cũ.');
        const map=expectInputMap(context);
        const parsed=decodeLegacyFile(sheet,{year:selection.year,month:selection.month,departmentCode:selection.department_code,departmentName},map);
        const message=`File: ${file.name}\nDạng: ${parsed.format}\nPhù hợp: ${parsed.recognized} dòng\nSẽ cập nhật: ${parsed.pending.length} ô\nĐang có dữ liệu sẽ được thay: ${parsed.duplicates.length} ô\n\nImport chỉ điền vào biểu mẫu tháng đang mở, CHƯA LƯU lên Neon. Tiếp tục?`;
        if (!window.confirm(message)) return;
        if (JSON.stringify(context.selection())!==selectionBefore) throw Error('Đã thay đổi kỳ báo cáo. Vui lòng import lại.');
        for (const {node,value} of parsed.pending) { if(context.setInputValue) context.setInputValue(node,value); else node.value=value; }
        context.refresh();context.updateCounter();
        context.notify(`Đã nạp ${parsed.pending.length} ô vào tháng ${selection.month}. Nhấn "Lưu bản nháp" để lưu.`);
      }
    } catch(e) { context.notify(e.message,true); }
    finally { fileInput.value='';up.disabled=false;refresh(); }
  });

  saveAll.addEventListener('click',async()=>{
    if (!staged) return;
    captureCurrentMonth(context);
    if (!staged) { refresh();context.notify('Không còn dữ liệu import chờ lưu.');return; }
    const selection=context.selection();
    if (staged.year!==Number(selection.year)||staged.department_code!==selection.department_code) {
      context.notify('Dữ liệu import thuộc khoa/phòng hoặc năm khác. Hãy quay lại đúng đơn vị và năm để lưu.',true);return;
    }
    const months=[...staged.months.values()].filter(m=>m.entries.length||m.notes.length).sort((a,b)=>a.month-b.month);
    if (!months.length) { staged=null;refresh();context.notify('Không còn dữ liệu chờ lưu.');return; }
    const monthLabels=months.map(m=>m.month).join(', ');
    if (!window.confirm(`Lưu dữ liệu Excel thành bản nháp cho các tháng: ${monthLabels}?\n\nHệ thống sẽ kiểm tra lại trạng thái từng tháng và lưu trong một giao dịch. Báo cáo không tự động gửi hoặc duyệt.`)) return;
    saveAll.disabled=true;
    try {
      const result=await context.saveYearImport({department_code:staged.department_code,year:staged.year,months});
      staged=null;
      context.notify(result.message||`Đã lưu dữ liệu ${months.length} tháng thành bản nháp.`);
      await context.reload();
    } catch(e) { context.notify(e.message,true); }
    finally { refresh(); }
  });

  // Khi người dùng sửa trực tiếp tháng đang xem, cập nhật phần dữ liệu đang chờ lưu.
  sel('entryContent').addEventListener('input',()=>{
    captureCurrentMonth(context);
    if (!staged) { saveAll.hidden=true;saveAll.disabled=true;hint.textContent='Không còn dữ liệu Excel chờ lưu.'; }
    else { saveAll.hidden=false;saveAll.disabled=!staged.months.size;saveAll.textContent=`Lưu tất cả tháng (${staged.months.size})`; }
  });
  window.addEventListener('beforeunload',event=>{
    if (!staged) return;
    event.preventDefault();event.returnValue='';
  });

  refresh.markSaved = params => {
    if (!staged || staged.year!==Number(params.year) || staged.department_code!==params.department_code) return;
    staged.months.delete(Number(params.month));
    if (!staged.months.size) staged=null;
    refresh();
  };
  refresh.hasStaged = () => Boolean(staged&&staged.months.size);
  refresh.discardStaged = () => { staged=null; refresh(); };
  return refresh;
}
