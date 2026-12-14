import {
 Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,BorderStyle,
 AlignmentType,VerticalAlignTable
} from 'docx';
import {err} from './http.mjs';
import {authorizeDepartment,normalizeAnnualRows,isMissingAnnualValue} from './annual-ai.mjs';

const FONT='Times New Roman';
const PAGE_WIDTH=11906;
const CONTENT_WIDTH=10080;
const line={style:BorderStyle.SINGLE,size:4,color:'7A7A7A'};
const tableBorders={top:line,bottom:line,left:line,right:line,insideHorizontal:line,insideVertical:line};
const noBorder={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
const noBorders={top:noBorder,bottom:noBorder,left:noBorder,right:noBorder,insideHorizontal:noBorder,insideVertical:noBorder};
const quarterName=q=>({1:'QUÝ I',2:'QUÝ II',3:'QUÝ III',4:'QUÝ IV'}[q]||`QUÝ ${q}`);
const clean=(value,max=1800)=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').trim().slice(0,max);

function paragraph(value,{bold=false,size=20,align=AlignmentType.LEFT,italic=false,after=80,before=0,indent=0,keepNext=false}={}){
 return new Paragraph({alignment:align,spacing:{before,after,line:280},indent:indent?{left:indent}:undefined,keepNext,
  children:[new TextRun({text:String(value??''),font:FONT,size,bold,italics:italic,color:'111111'})]});
}
function cell(value,width,{header=false,center=false,fontSize=15,bold=false,fill=null}={}){
 const lines=String(value??'').split(/\r?\n/);
 const children=lines.length?lines.map((lineText,index)=>new Paragraph({alignment:center?AlignmentType.CENTER:AlignmentType.LEFT,
  spacing:{before:0,after:index===lines.length-1?0:35,line:235},
  children:[new TextRun({text:lineText,font:FONT,size:fontSize,bold:bold||header,color:'111111'})]})):[paragraph('',{size:fontSize})];
 return new TableCell({width:{size:width,type:WidthType.DXA},verticalAlign:VerticalAlignTable.CENTER,
  margins:{top:65,bottom:65,left:70,right:70},
  ...(fill?{shading:{fill}}:header?{shading:{fill:'EAEAEA'}}:{}),children});
}
function dataTable(rows,headers,widths,{fontSize=14}={}){
 const header=new TableRow({tableHeader:true,children:headers.map((h,i)=>cell(h,widths[i],{header:true,center:true,fontSize:15}))});
 const body=rows.map(row=>new TableRow({children:row.map((value,index)=>cell(value,widths[index],{
  center:[0,3,4].includes(index),fontSize:index===0?13:fontSize
 }))}));
 return new Table({rows:[header,...body],width:{size:widths.reduce((a,b)=>a+b,0),type:WidthType.DXA},columnWidths:widths,borders:tableBorders});
}
function headerBlock(year,quarterLabel){
 const dateParts=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(new Date());
 const datePart=key=>dateParts.find(part=>part.type===key)?.value||'.....';
 const issueDate=`Nghệ An, ngày ${datePart('day')} tháng ${datePart('month')} năm ${datePart('year')}`;
 const headerTable=new Table({rows:[new TableRow({children:[
  new TableCell({width:{size:CONTENT_WIDTH/2,type:WidthType.DXA},borders:noBorders,children:[new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:20,line:250},children:[new TextRun({text:'CÔNG TY CP BỆNH VIỆN 115',font:FONT,size:19,bold:true}),new TextRun({text:'\nBỆNH VIỆN ĐA KHOA 115',font:FONT,size:19,bold:true}),new TextRun({text:'\nSố: ........../BC-ĐK115',font:FONT,size:17})]})]}),
  new TableCell({width:{size:CONTENT_WIDTH/2,type:WidthType.DXA},borders:noBorders,children:[new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:20,line:250},children:[new TextRun({text:'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',font:FONT,size:19,bold:true}),new TextRun({text:'\nĐộc lập - Tự do - Hạnh phúc',font:FONT,size:19,bold:true,underline:{color:'111111'}}),new TextRun({text:`\n${issueDate}`,font:FONT,size:17,italics:true})]})]})
 ]})],width:{size:CONTENT_WIDTH,type:WidthType.DXA},columnWidths:[CONTENT_WIDTH/2,CONTENT_WIDTH/2],borders:noBorders});
 const title=quarterLabel?`KẾT QUẢ ĐO LƯỜNG BỘ CHỈ SỐ CHẤT LƯỢNG BỆNH VIỆN ${quarterLabel} NĂM ${year}`:`KẾT QUẢ ĐO LƯỜNG BỘ CHỈ SỐ CHẤT LƯỢNG BỆNH VIỆN NĂM ${year}`;
 return [headerTable,paragraph('BÁO CÁO',{bold:true,size:27,align:AlignmentType.CENTER,before:110,after:35}),
  paragraph(title,{bold:true,size:22,align:AlignmentType.CENTER,after:180})];
}
function statusLabel(status,assessment=''){
 const labels={DAT:'Đạt',CHUA_DAT:'Chưa đạt',THAM_KHAO:'Tham khảo',CHUA_CO_MUC_TIEU:'Chưa cấu hình mục tiêu',CHUA_CO_DU_LIEU:'Chưa có số liệu',CHUA_DU_CO_SO:'Chưa đủ cơ sở đánh giá',KHONG_AP_DUNG:'Không áp dụng'};
 if(labels[status])return labels[status];
 const value=String(assessment||'');
 if(/^đạt/i.test(value))return 'Đạt';
 if(/^chưa đạt/i.test(value))return 'Chưa đạt';
 if(/tham khảo/i.test(value))return 'Tham khảo';
 if(/không áp dụng/i.test(value))return 'Không áp dụng';
 if(/chưa cấu hình/i.test(value))return 'Chưa cấu hình mục tiêu';
 if(/chưa có|thiếu dữ liệu/i.test(value))return 'Chưa có số liệu';
 return 'Chưa đủ cơ sở đánh giá';
}
function quarterCommentFor(rowComment,quarter){
 const list=Array.isArray(rowComment?.quarterComments)?rowComment.quarterComments:[];
 return list.find(item=>Number(item.quarter)===Number(quarter))||{};
}
function formatQuarterValue(row,quarter){
 const value=row.quarters[quarter-1]||'';
 return isMissingAnnualValue(value)?'Chưa có số liệu':value;
}
function reportRows(rows,rowComments,quarter=null){
 const commentMap=new Map((Array.isArray(rowComments)?rowComments:[]).map(item=>[Number(item.rowIndex),item]));
 return rows.map((row,index)=>{
  const ai=commentMap.get(row.rowIndex??index)||{};
  const qc=quarter?quarterCommentFor(ai,quarter):ai;
  const actual=quarter?formatQuarterValue(row,quarter):(isMissingAnnualValue(row.yearValue)?'Chưa đủ dữ liệu năm':row.yearValue);
  const status=quarter?statusLabel(qc.status,row.assessment):statusLabel(ai.status,row.assessment);
  const comment=clean(qc.comment||ai.comment,800);
  const actualAndAssessment=[actual,status,comment?`AI: ${comment}`:''].filter(Boolean).join('\n');
  const cause=clean(qc.cause||ai.cause,700)||'Chưa có thông tin nguyên nhân cụ thể trong dữ liệu; cần khoa/phòng xác minh.';
  const solution=clean(qc.solution||ai.solution,700)||'Tiếp tục theo dõi chỉ số, rà soát quy trình và cập nhật số liệu đúng kỳ.';
  return [String(index+1),row.item||'—',`${row.indicator}${row.field?`\n${row.field}`:''}`,row.target||'—',actualAndAssessment,cause,solution];
 });
}
function addAnalysisSection(children,analysis,comments){
 const overview=clean(comments||analysis?.overview,2200)||'Chưa có nhận xét tổng hợp.';
 children.push(paragraph('II. NHẬN XÉT',{bold:true,size:21,before:140,after:65,keepNext:true}));
 children.push(paragraph(overview,{size:18,after:100}));
 const sections=[
  ['1. Ưu điểm:',analysis?.strengths],
  ['2. Nhược điểm, tồn tại:',analysis?.limitations],
  ['3. Phân tích, so sánh xu hướng theo quý:',analysis?.crossQuarterAnalysis],
  ['4. Trách nhiệm của khoa/phòng/đơn vị:',analysis?.responsibilities]
 ];
 for(const [title,items] of sections){
  const list=Array.isArray(items)?items.map(x=>clean(x,700)).filter(Boolean):[];
  if(!list.length)continue;
  children.push(paragraph(title,{bold:true,size:18,before:55,after:35,keepNext:true}));
  for(const item of list)children.push(paragraph(`- ${item}`,{size:17,after:35,indent:220}));
 }
 children.push(paragraph('III. KẾT LUẬN',{bold:true,size:21,before:130,after:65,keepNext:true}));
 children.push(paragraph(clean(analysis?.conclusion,1800)||'Cần tiếp tục theo dõi, rà soát và triển khai các giải pháp cải tiến chất lượng trong kỳ tiếp theo.',{size:18,after:130}));
}
function addSignature(children){
 const sig=new Table({rows:[new TableRow({children:[
  new TableCell({width:{size:CONTENT_WIDTH/2,type:WidthType.DXA},borders:noBorders,children:[
   paragraph('PHÒNG QUẢN LÝ CHẤT LƯỢNG',{bold:true,size:18,align:AlignmentType.CENTER,after:40}),
   paragraph('(Ký, ghi rõ họ tên)',{italic:true,size:16,align:AlignmentType.CENTER,after:850})
  ]}),
  new TableCell({width:{size:CONTENT_WIDTH/2,type:WidthType.DXA},borders:noBorders,children:[
   paragraph('GIÁM ĐỐC BỆNH VIỆN',{bold:true,size:18,align:AlignmentType.CENTER,after:40}),
   paragraph('(Ký, đóng dấu, ghi rõ họ tên)',{italic:true,size:16,align:AlignmentType.CENTER,after:850})
  ]})
 ]})],width:{size:CONTENT_WIDTH,type:WidthType.DXA},columnWidths:[CONTENT_WIDTH/2,CONTENT_WIDTH/2],borders:noBorders});
 children.push(sig);
}
function safeFilePart(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').replace(/[^a-zA-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,50)||'Bao_cao';}
function normalizeReportMode(body){
 const reportMode=body.reportMode==='quarter'?'quarter':'annual';
 const selectedQuarters=[...new Set((Array.isArray(body.selectedQuarters)?body.selectedQuarters:[]).map(Number).filter(q=>Number.isInteger(q)&&q>=1&&q<=4))].sort((a,b)=>a-b);
 if(reportMode==='quarter'&&!selectedQuarters.length)throw err('Anh hãy tích chọn ít nhất một quý để xuất báo cáo.');
 return {reportMode,selectedQuarters};
}

export async function exportAnnualWord(body,user,res){
 const year=Number(body.year);
 if(!Number.isInteger(year)||year<2020||year>2100)throw err('Năm báo cáo không hợp lệ');
 const department=await authorizeDepartment(user,body.departmentCode);
 const {reportMode,selectedQuarters}=normalizeReportMode(body);
 const rows=normalizeAnnualRows(body.rows,Boolean(body.includeMonths));
 if(!rows.length)throw err('Không có dữ liệu chỉ số để xuất báo cáo.');
 const rowComments=Array.isArray(body.rowComments)?body.rowComments.slice(0,300):[];
 const rawAnalysis=body.analysis&&typeof body.analysis==='object'?body.analysis:{};
 const analysis={
  overview:clean(rawAnalysis.overview,2200),
  strengths:Array.isArray(rawAnalysis.strengths)?rawAnalysis.strengths.slice(0,8):[],
  limitations:Array.isArray(rawAnalysis.limitations)?rawAnalysis.limitations.slice(0,8):[],
  crossQuarterAnalysis:Array.isArray(rawAnalysis.crossQuarterAnalysis)?rawAnalysis.crossQuarterAnalysis.slice(0,8):[],
  responsibilities:Array.isArray(rawAnalysis.responsibilities)?rawAnalysis.responsibilities.slice(0,8):[],
  conclusion:clean(rawAnalysis.conclusion,1800)
 };
 const comments=clean(body.comments,12000);
 const children=[];
 const widths=[420,1250,1900,950,1450,1900,2210];
 const headers=['TT','Khoa/Phòng/Đơn vị','Chỉ số','Mục tiêu','Đánh giá thực hiện','Nguyên nhân','Giải pháp'];
 const intro=period=>`Thực hiện kế hoạch xây dựng và theo dõi Bộ chỉ số chất lượng bệnh viện năm ${year}; căn cứ số liệu do các khoa, phòng, đơn vị cung cấp, Phòng Quản lý chất lượng tổng hợp và báo cáo kết quả đo lường ${period} như sau:`;
 if(reportMode==='quarter'){
  selectedQuarters.forEach((quarter,index)=>{
   const label=({1:'QUÝ I',2:'QUÝ II',3:'QUÝ III',4:'QUÝ IV'})[quarter];
   if(index>0)children.push(new Paragraph({pageBreakBefore:true,children:[new TextRun({text:'',font:FONT,size:10})]}));
   children.push(...headerBlock(year,label));
   children.push(paragraph(intro(`${label.toLowerCase()} năm ${year}`),{size:18,after:130,indent:300}));
   children.push(paragraph('I. KẾT QUẢ CHỈ SỐ CHẤT LƯỢNG THEO KẾ HOẠCH',{bold:true,size:20,after:70,keepNext:true}));
   children.push(dataTable(reportRows(rows,rowComments,quarter),headers,widths,{fontSize:15}));
  });
 }else{
  children.push(...headerBlock(year,null));
  children.push(paragraph(intro(`năm ${year}`),{size:18,after:130,indent:300}));
  children.push(paragraph('I. KẾT QUẢ CHỈ SỐ CHẤT LƯỢNG THEO KẾ HOẠCH',{bold:true,size:20,after:70,keepNext:true}));
  const annualHeaders=['TT','Khoa/Phòng/Đơn vị','Chỉ số','Mục tiêu','Giá trị năm / Đánh giá','Nguyên nhân','Giải pháp'];
  children.push(dataTable(reportRows(rows,rowComments,null),annualHeaders,widths,{fontSize:15}));
 }
 addAnalysisSection(children,analysis,comments);
 children.push(paragraph('Báo cáo được tổng hợp từ dữ liệu đã nhập trên hệ thống. Nội dung nhận xét do AI hỗ trợ phân tích số liệu; người phụ trách cần rà soát, xác nhận trước khi trình ký và ban hành.',{size:15,italic:true,after:100}));
 addSignature(children);
 const doc=new Document({sections:[{properties:{page:{size:{width:PAGE_WIDTH,height:16838},margin:{top:720,bottom:720,left:900,right:900}}},children}]});
 const buffer=await Packer.toBuffer(doc);
 const periodPart=reportMode==='quarter'?`Q${selectedQuarters.join('-Q')}`:'Nam';
 const filename=`Bao_cao_QLCL_${periodPart}_${year}_${safeFilePart(department.code)}.docx`;
 res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 res.setHeader('Content-Disposition',`attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
 res.setHeader('Cache-Control','no-store');
 return res.status(200).send(buffer);
}
