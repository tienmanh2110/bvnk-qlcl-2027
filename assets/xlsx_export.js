/**
 * BVNK QLCL — xuất Excel .xlsx trực tiếp từ dữ liệu tổng hợp năm đang hiển thị.
 * Không phụ thuộc CDN, không đọc/ghi Neon, giữ đúng dữ liệu và phân quyền API hiện có.
 */
const BASE_HEADERS = ['Chỉ số', 'Khoa / Hạng mục', 'Trường dữ liệu'];
const MONTH_HEADERS = Array.from({length:12}, (_,i) => `Tháng ${i + 1}`);
const PERIOD_HEADERS = ['Quý I', 'Quý II', 'Quý III', 'Quý IV', 'Giá trị năm', 'Mục tiêu', 'Đánh giá'];
const HEADERS_WITH_MONTHS = [...BASE_HEADERS, ...MONTH_HEADERS, ...PERIOD_HEADERS];
const HEADERS_WITHOUT_MONTHS = [...BASE_HEADERS, ...PERIOD_HEADERS];

const te = new TextEncoder();
const u16 = (view, pos, value) => view.setUint16(pos, value, true);
const u32 = (view, pos, value) => view.setUint32(pos, value >>> 0, true);
const escapeXml = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

const CRC_TABLE = Array.from({length:256}, (_,i) => {
  let c=i;
  for (let j=0;j<8;j++) c=(c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  return c >>> 0;
});
function crc32(bytes) {
  let crc=0xFFFFFFFF;
  for(const byte of bytes)crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function zipXml(files) {
  const local=[], central=[];
  let offset=0, directorySize=0;
  for (const [path,xml] of Object.entries(files)) {
    const name=te.encode(path), data=te.encode(xml), crc=crc32(data);
    if(name.length>65535) throw Error('Tên tệp XLSX quá dài');
    const lh=new Uint8Array(30+name.length), lv=new DataView(lh.buffer);
    u32(lv,0,0x04034b50);u16(lv,4,20);u16(lv,6,0x0800);u16(lv,8,0);
    u16(lv,10,0);u16(lv,12,0);u32(lv,14,crc);
    u32(lv,18,data.length);u32(lv,22,data.length);u16(lv,26,name.length);u16(lv,28,0);
    lh.set(name,30);
    local.push(lh,data);
    const ch=new Uint8Array(46+name.length), cv=new DataView(ch.buffer);
    u32(cv,0,0x02014b50);u16(cv,4,20);u16(cv,6,20);u16(cv,8,0x0800);
    u16(cv,10,0);u16(cv,12,0);u16(cv,14,0);u32(cv,16,crc);
    u32(cv,20,data.length);u32(cv,24,data.length);u16(cv,28,name.length);
    u16(cv,30,0);u16(cv,32,0);u16(cv,34,0);u16(cv,36,0);
    u32(cv,38,0);u32(cv,42,offset);ch.set(name,46);
    central.push(ch);
    offset+=lh.length+data.length;directorySize+=ch.length;
  }
  const end=new Uint8Array(22), dv=new DataView(end.buffer);
  u32(dv,0,0x06054b50);u16(dv,4,0);u16(dv,6,0);
  u16(dv,8,central.length);u16(dv,10,central.length);
  u32(dv,12,directorySize);u32(dv,16,offset);u16(dv,20,0);
  return new Blob([...local,...central,end],{
    type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}
function colName(column0) {
  let n=column0+1,s='';
  while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}
  return s;
}
/** Chỉ diễn giải cột giá trị (D:T) thành số; cột mô tả và mục tiêu vẫn là chữ. */
function parseViNumeric(value){
  if (typeof value==='number') return Number.isFinite(value)?value:null;
  const text=String(value ?? '').trim().replace(/[\u00A0\u202F\s]/g,'');
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text))return null;
  const n=Number(text.replace(/\./g,'').replace(',','.'));
  return Number.isFinite(n)?n:null;
}
function cellXml(r,c,value,{style=4,numeric=false}={}){
  const address=`${colName(c)}${r}`;
  if(value===null || value===undefined || value==='' || value==='—')return '';
  if(numeric){
    const number=parseViNumeric(value);
    if(number!==null){
      const frac=Math.abs(number - Math.round(number))>1e-10;
      const id=style===8 ? (frac?9:8) : (frac?7:6);
      return `<c r="${address}" s="${id}"><v>${number}</v></c>`;
    }
  }
  return `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}
const stylesXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="5">
<font><sz val="10"/><name val="Aptos"/><color rgb="FF24384A"/></font>
<font><b/><sz val="16"/><name val="Aptos"/><color rgb="FFFFFFFF"/></font>
<font><b/><sz val="10"/><name val="Aptos"/><color rgb="FFFFFFFF"/></font>
<font><b/><sz val="10"/><name val="Aptos"/><color rgb="FF12665E"/></font>
<font><sz val="10"/><name val="Aptos"/><color rgb="FF52687A"/></font>
</fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF123B54"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF157B89"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF6F8"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8F5F3"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="hair"><color rgb="FFDDE7EB"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="3" fontId="0" fillId="5" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="164" fontId="0" fillId="5" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Tạo file .xlsx từ các dòng hiện có trong state.annualRows. */
export function createAnnualXlsxBlob({year,departmentName,rows,includeMonths=true}){
  if(!Array.isArray(rows))throw Error('Không có dữ liệu tổng hợp để xuất');
  const headers=includeMonths?HEADERS_WITH_MONTHS:HEADERS_WITHOUT_MONTHS;
  const colCount=headers.length;const lastCol=colName(colCount-1);
  let previousIndicator='';const data=[];
  for(let i=0;i<rows.length;i++){
    const original=Array.isArray(rows[i])?rows[i]:[];
    // Bản tổng hợp CSKH chỉ có chỉ số 7–8 theo quý: bỏ 12 cột tháng khỏi Excel.
    const source=includeMonths?original:[...original.slice(0,3),...original.slice(15)];
    const row=Array.from({length:colCount}, (_,j)=>source[j]??'');
    const changed=String(row[0])!==previousIndicator;
    previousIndicator=String(row[0]);
    const cells=row.map((v,j)=>{
      if(j===0)return cellXml(i+6,j,v,{style:changed?10:4});
      const numericEnd=includeMonths?19:7;
      if(j>=3&&j<=numericEnd){
        const numericStyle=includeMonths?(j>=15?8:4):8;
        return cellXml(i+6,j,v,{style:numericStyle,numeric:true});
      }
      return cellXml(i+6,j,v,{style:i%2===0?4:5});
    }).join('');
    data.push(`<row r="${i+6}" ht="24" customHeight="1">${cells}</row>`);
  }
  const header=headers.map((x,j)=>cellXml(5,j,x,{style:3})).join('');
  const cols=headers.map((_,i)=>{
    const w=i===0?47:i===1?24:i===2?21:includeMonths?(i<=14?13:i<=19?16:i===20?22:21):(i<=6?16:i===7?16:i===8?16:22);
    return `<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`;
  }).join('');
  const note=includeMonths
    ?'Quý = trung bình đủ 3 tháng; giá trị năm = trung bình đủ 4 quý. Đánh giá = trung bình các quý đủ dữ liệu (1–4 quý); ô trống được bỏ qua.'
    :'Chỉ số 7 và 8 của CSKH nhập trực tiếp theo quý; giá trị năm = trung bình đủ 4 quý. Ô trống được bỏ qua.';
  const title=`BỆNH VIỆN NGOẠI KHOA 115 NGHỆ AN — TỔNG HỢP CHỈ SỐ CHẤT LƯỢNG ${year}`;
  const meta=`Đơn vị phụ trách: ${departmentName || '—'}  |  Năm báo cáo: ${year}`;
  // OOXML Excel yêu cầu autoFilter xuất hiện trước mergeCells trong worksheet.
  // Lỗi phiên bản trước: đặt autoFilter sau mergeCells => Excel Repair và xóa dữ liệu sheet.
  const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <dimension ref="A1:${lastCol}${Math.max(5,5+rows.length)}"/>
    <sheetViews><sheetView workbookViewId="0"><pane xSplit="3" ySplit="5" topLeftCell="D6" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D6" sqref="D6"/></sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="18"/>
    <cols>${cols}</cols><sheetData>
      <row r="1" ht="34" customHeight="1">${cellXml(1,0,title,{style:1})}</row>
      <row r="2" ht="24" customHeight="1">${cellXml(2,0,meta,{style:2})}</row>
      <row r="3" ht="23" customHeight="1">${cellXml(3,0,note,{style:2})}</row>
      <row r="4" ht="10" customHeight="1"/>
      <row r="5" ht="42" customHeight="1">${header}</row>
      ${data.join('')}
    </sheetData>
    <autoFilter ref="A5:${lastCol}${Math.max(5,5+rows.length)}"/>
    <mergeCells count="3"><mergeCell ref="A1:${lastCol}1"/><mergeCell ref="A2:${lastCol}2"/><mergeCell ref="A3:${lastCol}3"/></mergeCells>
    <pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  </worksheet>`;
  const wb=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <sheets><sheet name="Tổng hợp ${escapeXml(year)}" sheetId="1" r:id="rId1"/></sheets>
  </workbook>`;
  const rels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  </Relationships>`;
  const rootRels=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  </Relationships>`;
  const types=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  </Types>`;
  return zipXml({
    '[Content_Types].xml':types,
    '_rels/.rels':rootRels,
    'xl/workbook.xml':wb,
    'xl/_rels/workbook.xml.rels':rels,
    'xl/worksheets/sheet1.xml':sheet,
    'xl/styles.xml':stylesXml
  });
}

export function downloadAnnualXlsx(params){
  if(!params.rows || params.rows.length===0)throw Error('Chưa có dữ liệu để xuất Excel.');
  const blob=createAnnualXlsxBlob(params);
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  const code=String(params.departmentCode||'QLCL').replace(/[^a-zA-Z0-9_-]/g,'_');
  a.download=`BVNK_QLCL_${code}_${params.year}.xlsx`;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

// Dùng chung bộ đóng gói XLSX đã kiểm thử cho tính năng tải mẫu nhập theo tháng.
export { zipXml, escapeXml, stylesXml };
