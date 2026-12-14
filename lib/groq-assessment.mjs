import {ok,err} from './http.mjs';
import {
  authorizeDepartment,normalizeAnnualRows,rowsWithData,
  buildAnnualAIInput,evaluateQuarterStatus,isMissingAnnualValue
} from './annual-ai.mjs';

const quarterName=q=>({1:'Quý I',2:'Quý II',3:'Quý III',4:'Quý IV'}[q]||`Quý ${q}`);
const cleanText=(value,max=1800)=>String(value??'').trim().slice(0,max);

function normalizeMode(body){
 const reportMode=body.reportMode==='quarter'?'quarter':'annual';
 const selectedQuarters=[...new Set((Array.isArray(body.selectedQuarters)?body.selectedQuarters:[])
   .map(Number).filter(q=>Number.isInteger(q)&&q>=1&&q<=4))].sort((a,b)=>a-b);
 if(reportMode==='quarter'&&!selectedQuarters.length)throw err('Anh hãy tích chọn ít nhất một quý để phân tích và xuất báo cáo.');
 return {reportMode,selectedQuarters};
}


function buildSummaryStats(rows,reportMode,selectedQuarters){
 const countRows=items=>{
  const counts={dat:0,chuaDat:0,thamKhao:0,chuaMucTieu:0,thieuDuLieu:0,khongApDung:0,chuaDuCoSo:0};
  for(const item of items){
   const status=item.status;
   if(status==='DAT')counts.dat++;
   else if(status==='CHUA_DAT')counts.chuaDat++;
   else if(status==='THAM_KHAO')counts.thamKhao++;
   else if(status==='CHUA_CO_MUC_TIEU')counts.chuaMucTieu++;
   else if(status==='CHUA_CO_DU_LIEU')counts.thieuDuLieu++;
   else if(status==='KHONG_AP_DUNG')counts.khongApDung++;
   else counts.chuaDuCoSo++;
  }
  return counts;
 };
 if(reportMode==='quarter'){
  return {totalRows:rows.length,withAnyData:rowsWithData(rows).length,byQuarter:selectedQuarters.map(q=>({
   quarter:q,...countRows(rows.map(row=>({status:evaluateQuarterStatus(row.quarters[q-1]||'',row.target,row.assessment,row.indicator,row.field)})))
  }))};
 }
 const annualStatuses=rows.map(row=>{
  const value=String(row.assessment||'').toLowerCase();
  let status='CHUA_DU_CO_SO';
  if(value.startsWith('đạt'))status='DAT';
  else if(value.startsWith('chưa đạt'))status='CHUA_DAT';
  else if(value.includes('tham khảo'))status='THAM_KHAO';
  else if(value.includes('không áp dụng'))status='KHONG_AP_DUNG';
  else if(value.includes('chưa cấu hình'))status='CHUA_CO_MUC_TIEU';
  else if(value.includes('chưa có'))status='CHUA_CO_DU_LIEU';
  return {status};
 });
 return {totalRows:rows.length,withAnyData:rowsWithData(rows).length,annual:countRows(annualStatuses),byQuarter:[1,2,3,4].map(q=>({
  quarter:q,...countRows(rows.map(row=>({status:evaluateQuarterStatus(row.quarters[q-1]||'',row.target,row.assessment,row.indicator,row.field)})))
 }))};
}

function analysisFallback(reportMode,selectedQuarters){
 const scope=reportMode==='quarter'?selectedQuarters.map(quarterName).join(', '):'cả năm';
 return {
  overview:`Chưa có đủ dữ liệu để AI đưa ra nhận xét cho ${scope}.`,
  strengths:[],limitations:['Chưa có dữ liệu phù hợp trong kỳ được chọn để đánh giá.'],
  crossQuarterAnalysis:[],responsibilities:['Các khoa/phòng cần rà soát và cập nhật số liệu đúng kỳ, đầy đủ trước khi đánh giá.'],
  conclusion:'Chưa đủ cơ sở dữ liệu để kết luận kết quả thực hiện bộ chỉ số chất lượng.'
 };
}

function normalizeAnalysis(raw,reportMode,selectedQuarters){
 const source=raw&&typeof raw==='object'?raw:{};
 const asList=value=>Array.isArray(value)?value.map(v=>cleanText(v,700)).filter(Boolean).slice(0,8):[];
 return {
  overview:cleanText(source.overview||source.tong_quan,1800)||analysisFallback(reportMode,selectedQuarters).overview,
  strengths:asList(source.strengths||source.uu_diem),
  limitations:asList(source.limitations||source.weaknesses||source.ton_tai),
  crossQuarterAnalysis:asList(source.crossQuarterAnalysis||source.quarter_comparison||source.so_sanh_quy),
  responsibilities:asList(source.responsibilities||source.trach_nhiem),
  conclusion:cleanText(source.conclusion||source.ket_luan,1800)||'Cần tiếp tục theo dõi và cập nhật dữ liệu để có kết luận đầy đủ.'
 };
}

function parseModelJSON(content){
 const raw=String(content||'').trim();
 try{return JSON.parse(raw);}catch{}
 const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
 if(start>=0&&end>start){try{return JSON.parse(raw.slice(start,end+1));}catch{}}
 return null;
}

function rowFallback(row,reportMode,selectedQuarters){
 if(reportMode==='quarter'){
  return {rowIndex:row.rowIndex,quarterComments:selectedQuarters.map(q=>{
   const value=row.quarters[q-1]||'';
   const noValue=isMissingAnnualValue(value);
   const status=evaluateQuarterStatus(value,row.target,row.assessment,row.indicator,row.field);
   return {
    quarter:q,status,
    comment:noValue?`${quarterName(q)} chưa có số liệu; chưa đủ cơ sở đánh giá hoặc so sánh.`:`${quarterName(q)} có số liệu ${value}, nhưng AI chưa tạo được nhận xét chi tiết cho dòng này.`,
    cause:'Hệ thống chưa có thông tin nguyên nhân cụ thể; cần khoa/phòng xác minh.',
    solution:noValue?'Bổ sung số liệu của quý được chọn và kiểm tra tính đầy đủ, chính xác trước khi chốt báo cáo.':'Tiếp tục theo dõi chỉ số, rà soát dữ liệu và duy trì/điều chỉnh biện pháp quản lý phù hợp.'
   };
  })};
 }
 const hasData=rowsWithData([row]).length>0;
 return {rowIndex:row.rowIndex,status:'THEO_DOI',
  comment:hasData?'Đã có số liệu trong năm nhưng AI chưa tạo được nhận xét chi tiết cho dòng này.':'Chưa có số liệu trong năm; chưa đủ cơ sở đánh giá xu hướng.',
  cause:'Hệ thống chưa có thông tin nguyên nhân cụ thể; cần khoa/phòng xác minh.',
  solution:'Rà soát việc thu thập, theo dõi và cập nhật số liệu theo kỳ.'};
}

function buildRowComments(rows,modelRows,reportMode,selectedQuarters){
 const byIndex=new Map((Array.isArray(modelRows)?modelRows:[])
  .filter(x=>x&&Number.isInteger(Number(x.rowIndex))).map(x=>[Number(x.rowIndex),x]));
 return rows.map(row=>{
  const raw=byIndex.get(row.rowIndex);
  const hasAnyData=rowsWithData([row]).length>0;
  if(!hasAnyData)return rowFallback(row,reportMode,selectedQuarters);
  if(!raw)return rowFallback(row,reportMode,selectedQuarters);
  if(reportMode==='quarter'){
   const rawQuarters=Array.isArray(raw.quarterComments)?raw.quarterComments:Array.isArray(raw.quarters)?raw.quarters:[];
   const quarterMap=new Map(rawQuarters.map(x=>[Number(x.quarter),x]));
   return {rowIndex:row.rowIndex,quarterComments:selectedQuarters.map(q=>{
    const item=quarterMap.get(q)||{};
    const value=row.quarters[q-1]||'';
    const computedStatus=evaluateQuarterStatus(value,row.target,row.assessment,row.indicator,row.field);
    const noValue=isMissingAnnualValue(value);
    return {
     quarter:q,status:computedStatus,
     comment:cleanText(item.comment||item.assessment,900)||(noValue?`${quarterName(q)} chưa có số liệu; chưa đủ cơ sở đánh giá.`:`Có số liệu ${quarterName(q)} nhưng AI chưa tạo được nhận xét chi tiết.`),
     cause:cleanText(item.cause,700)||(computedStatus==='CHUA_DAT'?'Chưa có dữ liệu nguyên nhân cụ thể; cần khoa/phòng xác minh tại quy trình thực hiện.':'Không ghi nhận nguyên nhân bất thường từ dữ liệu hiện có.'),
     solution:cleanText(item.solution,700)||'Tiếp tục theo dõi chỉ số, rà soát dữ liệu và duy trì/điều chỉnh biện pháp quản lý phù hợp.'
    };
   })};
  }
  return {
   rowIndex:row.rowIndex,
   status:cleanText(raw.status,40)||'THEO_DOI',
   comment:cleanText(raw.comment||raw.assessment,1200)||'AI chưa tạo được nhận xét chi tiết cho dòng này.',
   cause:cleanText(raw.cause,800)||'Chưa có dữ liệu nguyên nhân cụ thể; cần khoa/phòng xác minh.',
   solution:cleanText(raw.solution,800)||'Tiếp tục theo dõi, rà soát quy trình và cập nhật số liệu theo kỳ.'
  };
 });
}

function formatAnalysis(analysis,reportMode,selectedQuarters){
 const scope=reportMode==='quarter'?selectedQuarters.map(quarterName).join(', '):'toàn năm';
 return `${scope}: ${analysis.overview}`;
}

function parseRateDuration(value){
 if(value===null||value===undefined||value==='')return null;
 const text=String(value).trim();
 if(/^\d+(?:\.\d+)?$/.test(text))return Number(text);
 let total=0,matched=false;
 const re=/(\d+(?:\.\d+)?)(ms|s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?)/gi;
 for(const part of text.matchAll(re)){
  matched=true;const amount=Number(part[1]);const unit=part[2].toLowerCase();
  if(unit==='ms')total+=amount/1000;
  else if(['m','min','mins','minute','minutes'].includes(unit))total+=amount*60;
  else if(['h','hr','hrs','hour','hours'].includes(unit))total+=amount*3600;
  else total+=amount;
 }
 return matched?total:null;
}
function numericHeader(headers,name){
 const value=headers.get(name);if(value===null||value==='')return null;
 const number=Number(value);return Number.isFinite(number)?number:null;
}
function readGroqRateLimit(response){
 const headers=response.headers;
 return {
  retryAfterSeconds:parseRateDuration(headers.get('retry-after')),
  limitRequests:numericHeader(headers,'x-ratelimit-limit-requests'),
  remainingRequests:numericHeader(headers,'x-ratelimit-remaining-requests'),
  resetRequestsSeconds:parseRateDuration(headers.get('x-ratelimit-reset-requests')),
  limitTokens:numericHeader(headers,'x-ratelimit-limit-tokens'),
  remainingTokens:numericHeader(headers,'x-ratelimit-remaining-tokens'),
  resetTokensSeconds:parseRateDuration(headers.get('x-ratelimit-reset-tokens'))
 };
}
function retrySecondsFromMessage(message){
 const match=String(message||'').match(/(?:try again in|retry in|thử lại sau)\s*(\d+(?:[.,]\d+)?)\s*(ms|s|sec|seconds?|m|min|minutes?)/i);
 if(!match)return null;
 const amount=Number(match[1].replace(',','.'));
 return /^(m|min|minutes?)$/i.test(match[2])?amount*60:/^ms$/i.test(match[2])?amount/1000:amount;
}
async function callGroq(apiKey,requestBody){
 let response;
 const serialized=JSON.stringify(requestBody);
 const requestBytes=new TextEncoder().encode(serialized).length;
 try{
  response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
   method:'POST',headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json'},
   body:serialized,signal:AbortSignal.timeout(60000)
  });
 }catch(e){throw err('Không kết nối được Groq API. Kiểm tra mạng hoặc thử lại sau.',502);}
 const rateLimit=readGroqRateLimit(response);
 const raw=await response.text().catch(()=> '');
 let result={};
 try{result=raw?JSON.parse(raw):{};}catch{result={rawMessage:cleanText(raw,500)};}
 return {response,result,requestBytes,rateLimit};
}

function groqErrorMessage(result,response){
 return cleanText(result?.error?.message||result?.message||result?.rawMessage||`Groq trả lỗi HTTP ${response.status}`,700);
}

export async function runAnnualAssessment(body,user,res){
 const year=Number(body.year);
 if(!Number.isInteger(year)||year<2020||year>2100)throw err('Năm báo cáo không hợp lệ');
 const department=await authorizeDepartment(user,body.departmentCode);
 const {reportMode,selectedQuarters}=normalizeMode(body);
 const rowOffset=Number.isInteger(Number(body.rowOffset))&&Number(body.rowOffset)>=0?Number(body.rowOffset):0;
 const rows=normalizeAnnualRows(body.rows,Boolean(body.includeMonths));
 rows.forEach(row=>{row.rowIndex+=rowOffset;});
 const dataRows=rowsWithData(rows);
 if(!rows.length)throw err('Không có dòng chỉ số để phân tích.');

 // Một lô không có dữ liệu thì trả nhận xét dự phòng, không gọi Groq và không tiêu tốn token.
 if(!dataRows.length){
  const analysis=analysisFallback(reportMode,selectedQuarters);
  const rowComments=buildRowComments(rows,[],reportMode,selectedQuarters);
  return ok(res,{comments:formatAnalysis(analysis,reportMode,selectedQuarters),analysis,rowComments,
   model:'Không gọi AI - không có dữ liệu',year,department:department.name,reportMode,selectedQuarters,
   analyzedRows:0,totalRows:rows.length,rowOffset});
 }

 const apiKey=process.env.GROQ_API_KEY;
 if(!apiKey)throw err('Chưa cấu hình GROQ_API_KEY trên Vercel. Hãy thêm API Key trong Settings → Environment Variables rồi Redeploy.',503);
 const model=process.env.GROQ_MODEL||'openai/gpt-oss-20b';
 // Không gửi lại 12 tháng: quý và giá trị năm đã được hệ thống tính sẵn, đủ để so sánh xu hướng.
 const inputRows=dataRows.map(row=>{
  const item=buildAnnualAIInput(row,reportMode,selectedQuarters);
  item.monthsEntered=row.months.filter(value=>!isMissingAnnualValue(value)).length;
  delete item.months;
  return item;
 });
 const focusText=reportMode==='quarter'?selectedQuarters.map(quarterName).join(', '):'toàn bộ năm và các quý có dữ liệu';
 const system=`Bạn là chuyên viên phân tích quản lý chất lượng bệnh viện. Bạn đang đánh giá BẢNG TỔNG HỢP của đơn vị phụ trách: ${department.name} (mã ${department.code}).
PHẠM VI BẮT BUỘC:
- Chỉ đánh giá các dòng chỉ số được gửi trong dữ liệu của bảng ${department.name}; tuyệt đối không phân tích hoặc yêu cầu dữ liệu từ báo cáo của đơn vị khác.
- Trường item/departmentOrItem (ví dụ Toàn viện, Khoa Cấp cứu, Khoa Khám bệnh...) là các dòng hạng mục nằm bên trong chính bảng tổng hợp của ${department.name}; phải nhận xét từng dòng được cung cấp, không dùng trường này để mở rộng phạm vi sang bảng của khoa/phòng khác.
- Không tự thêm chỉ số ngoài danh sách đầu vào. Mỗi rowIndex đầu vào phải có đúng một nhận xét tương ứng.
QUY TẮC ĐÁNH GIÁ:
- Chỉ dùng số liệu đầu vào; không tự tạo số, mục tiêu hoặc nguyên nhân. Không khẳng định quan hệ nhân quả nếu dữ liệu không chứng minh.
- So sánh các quý liền kề khi cả hai có số liệu; nêu giá trị và chênh lệch. Thiếu quý thì ghi không đủ cơ sở so sánh. Nếu monthsEntered từ 1 đến 2 và chưa có giá trị quý, ghi rõ chưa đủ 3 tháng để tính quý.
- Đọc đúng chiều mục tiêu ≥ hoặc ≤. “Tham khảo” không kết luận đạt/chưa đạt. Không có mục tiêu thì chỉ mô tả xu hướng. Ô trống không phải số 0.
- Trường comment là nội dung sẽ hiển thị trực tiếp trong một ô Excel ở cột “Đánh giá”. Viết 2–3 câu ngắn, cụ thể: nêu giá trị thực tế và xu hướng qua các quý; kết luận đạt/chưa đạt mục tiêu nếu có mục tiêu; cuối cùng nêu việc cần tiếp tục hoặc giải pháp. Nếu thiếu căn cứ thì nói rõ.
- Không viết nhận xét chung chung như “tiếp tục theo dõi” khi dữ liệu cho phép nêu con số và xu hướng cụ thể. Nguyên nhân không có trong dữ liệu phải ghi rõ chưa đủ thông tin, cần đơn vị xác minh; không tự suy đoán.
- Văn phong hành chính, ngắn gọn, giống phần nhận xét trong file Excel mẫu. Cause và solution vẫn điền riêng, mỗi phần tối đa 1 câu.
- Trả DUY NHẤT JSON hợp lệ theo cấu trúc:
{"overview":"...","strengths":["..."],"limitations":["..."],"crossQuarterAnalysis":["..."],"responsibilities":["..."],"conclusion":"...","rows":[{"rowIndex":0,"comment":"...","cause":"...","solution":"...","quarterComments":[{"quarter":1,"comment":"...","cause":"...","solution":"..."}]}]}
- Mỗi rowIndex đầu vào phải có đúng một dòng kết quả. Với reportMode=quarter, tạo quarterComments cho từng focusQuarter; với reportMode=annual, tạo comment/cause/solution cho cả năm. Mỗi mảng nhận xét tổng hợp tối đa 3 ý; nếu không có căn cứ, để mảng rỗng.
- Phạm vi báo cáo: ${focusText}. Năm ${year}. Đơn vị: ${department.name}.`;
 const payload={year,department:department.name,reportMode,selectedQuarters,scope:focusText,
  summaryStats:buildSummaryStats(rows,reportMode,selectedQuarters),
  instructions:reportMode==='quarter'?'Đánh giá riêng từng quý được chọn; so sánh với quý liền trước nếu có số liệu.':'Đánh giá toàn năm, so sánh xu hướng giữa các quý và tình trạng đạt mục tiêu.',
  rows:inputRows};
 const standardRequest={model,messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(payload)}],
  temperature:0.1,max_completion_tokens:Math.min(6000,Math.max(1800,dataRows.length*180+900)),response_format:{type:'json_object'}};
 let call=await callGroq(apiKey,standardRequest);
 let response=call.response,result=call.result;
 // HTTP 413: thử lại một lần bằng dữ liệu tối giản, không có thống kê lặp hoặc trường phụ.
 if(response.status===413){
  const compactSystem=`Phân tích chất lượng bệnh viện bằng tiếng Việt, khách quan và ngắn gọn. Chỉ dùng dữ liệu được gửi; không bịa nguyên nhân. Đọc đúng mục tiêu ≥/≤; thiếu số liệu thì ghi chưa đủ cơ sở; “Tham khảo” không kết luận đạt/chưa đạt. So sánh quý khi đủ dữ liệu, nêu chênh lệch; nguyên nhân không có trong dữ liệu phải ghi cần xác minh. Trả duy nhất JSON: {"overview":"...","strengths":[],"limitations":[],"crossQuarterAnalysis":[],"responsibilities":[],"conclusion":"...","rows":[{"rowIndex":0,"status":"THEO_DOI","comment":"...","cause":"...","solution":"...","quarterComments":[{"quarter":1,"comment":"...","cause":"...","solution":"..."}]}]}. Mỗi dòng đầu vào phải có đúng một kết quả. Nhận xét 1 câu; nguyên nhân và giải pháp mỗi phần 1 câu.`;
  const compactRows=inputRows.map(item=>({
   rowIndex:item.rowIndex,indicator:item.indicator,item:item.departmentOrItem,field:item.field,
   target:item.target,assessment:item.currentAutomaticAssessment,year:item.yearValue,
   monthsEntered:item.monthsEntered,focusQuarters:item.focusQuarters,
   quarters:(item.quarters||[]).map(q=>({q:q.quarter,value:q.value,status:q.status,previous:q.previousValue,delta:q.difference}))
  }));
  const compactRequest={model,messages:[{role:'system',content:compactSystem},{role:'user',content:JSON.stringify({year,department:department.name,mode:reportMode,selectedQuarters,rows:compactRows})}],
   temperature:0.1,max_completion_tokens:4096,response_format:{type:'json_object'}};
  call=await callGroq(apiKey,compactRequest);
  response=call.response;result=call.result;
 }
 // Groq đôi khi trả HTTP 400 khi không thể hoàn tất JSON trong giới hạn token.
 // Thử lại một lần với dữ liệu rút gọn, tăng token đầu ra và bỏ response_format
 // để tránh bộ ép JSON của nhà cung cấp từ chối nội dung gần hợp lệ.
 if(response.status===400&&/failed to generate json|failed_generation|json/i.test(groqErrorMessage(result,response))){
  const retryRows=inputRows.map(item=>({
   rowIndex:item.rowIndex,indicator:item.indicator,item:item.departmentOrItem,field:item.field,
   target:item.target,assessment:item.currentAutomaticAssessment,year:item.yearValue,
   monthsEntered:item.monthsEntered,focusQuarters:item.focusQuarters,
   quarters:(item.quarters||[]).map(q=>({quarter:q.quarter,value:q.value,status:q.status,previousValue:q.previousValue,difference:q.difference}))
  }));
  const retrySystem=`Bạn là chuyên viên quản lý chất lượng bệnh viện, đang đánh giá riêng bảng tổng hợp của ${department.name}. Chỉ nhận xét các dòng gửi trong yêu cầu; item là hạng mục nằm trong bảng này, không được mở rộng sang báo cáo của đơn vị khác. Trường comment phải là nhận xét Excel 2–3 câu, nêu số liệu, xu hướng, đạt/chưa đạt mục tiêu và hướng xử lý khi có căn cứ. Không bịa số liệu hoặc nguyên nhân. Trả lời bằng tiếng Việt, ngắn gọn. BẮT BUỘC trả về duy nhất một đối tượng JSON hợp lệ, không markdown, không lời dẫn, không dấu phẩy thừa. Cấu trúc: {"overview":"","strengths":[],"limitations":[],"crossQuarterAnalysis":[],"responsibilities":[],"conclusion":"","rows":[{"rowIndex":0,"comment":"","cause":"","solution":"","quarterComments":[{"quarter":1,"comment":"","cause":"","solution":""}]}]}. Mỗi rowIndex phải có một kết quả. Với báo cáo quý, tạo quarterComments cho các quý được chọn; với báo cáo năm, tạo comment/cause/solution. Nguyên nhân không có dữ liệu phải ghi cần xác minh. Mục tiêu ≥/≤ phải đọc đúng chiều; thiếu dữ liệu không được coi là 0.`;
  const retryRequest={model,messages:[{role:'system',content:retrySystem},{role:'user',content:JSON.stringify({year,department:department.name,reportMode,selectedQuarters,rows:retryRows})}],
   temperature:0.1,max_completion_tokens:6000};
  call=await callGroq(apiKey,retryRequest);
  response=call.response;result=call.result;
 }
 if(!response.ok){
  const detail=groqErrorMessage(result,response);
  if(response.status===413||/request too large|payload too large|too many tokens|prompt.*too long|context length/i.test(detail)){
   throw err(`Groq vẫn từ chối yêu cầu với HTTP 413 sau khi đã rút gọn dữ liệu (kích thước yêu cầu cuối ${call.requestBytes} byte). Hãy kiểm tra model GROQ_MODEL đang cấu hình hoặc giới hạn payload của cổng API. Chi tiết: ${detail}`,413);
  }
  if(response.status===429||/rate limit reached|rate_limit_exceeded/i.test(detail)){
   const rate=call.rateLimit||{};
   const lower=detail.toLowerCase();
   const dailyTokenLimit=/\b(tpd|tokens per day|token per day|per-day token)\b/.test(lower);
   const dailyRequestLimit=/\b(rpd|requests per day|request per day)\b/.test(lower)||
    (rate.remainingRequests===0&&Number(rate.resetRequestsSeconds||0)>300);
   if(dailyTokenLimit||dailyRequestLimit){
    const reset=dailyRequestLimit?rate.resetRequestsSeconds:null;
    const resetText=reset&&reset>0?` Thời gian làm mới dự kiến sau khoảng ${Math.ceil(reset/60)} phút.`:' Hãy kiểm tra mục Limits trong Groq Console để xem thời điểm cấp lại hạn mức.';
    const kind=dailyTokenLimit?'token/ngày (TPD)':'yêu cầu/ngày (RPD)';
    throw err(`Groq đã hết hạn mức ${kind}.${resetText} Không nên tự động gọi lại liên tục. Chi tiết: ${detail}`,429);
   }
   const fromMessage=retrySecondsFromMessage(detail);
   const retryAfter=rate.retryAfterSeconds??fromMessage??rate.resetTokensSeconds??15;
   const retry=Math.max(1,Math.min(3600,Math.ceil(retryAfter+1)));
   const reason=/\b(tpm|tokens per minute|input tokens per minute|output tokens per minute)\b/.test(lower)?'token/phút (TPM)':
    /\b(rpm|requests per minute|request per minute)\b/.test(lower)?'yêu cầu/phút (RPM)':'tốc độ truy cập';
   const remaining=rate.remainingTokens!==null&&rate.remainingTokens!==undefined?` Còn ${rate.remainingTokens}/${rate.limitTokens??'?'} token trong cửa sổ hiện tại.`:'';
   throw err(`Groq đang giới hạn ${reason}. Hệ thống cần chờ ${retry} giây rồi mới thử lại.${remaining} Chi tiết: ${detail}`,429);
  }
  throw err(`Groq API HTTP ${response.status}: ${detail}`,502);
 }
 const content=result?.choices?.[0]?.message?.content;
 const parsed=parseModelJSON(content);
 // Không làm hỏng toàn bộ báo cáo nếu mô hình vẫn trả JSON thiếu/sai định dạng.
 // Dữ liệu gốc và đánh giá tự động của hệ thống vẫn được giữ; các nhận xét thiếu
 // sẽ được điền bằng nội dung dự phòng có nêu rõ giới hạn dữ liệu.
 const safeParsed=parsed&&typeof parsed==='object'?parsed:{};
 const analysis=normalizeAnalysis(safeParsed,reportMode,selectedQuarters);
 const rowComments=buildRowComments(rows,Array.isArray(safeParsed.rows)?safeParsed.rows:[],reportMode,selectedQuarters);
 const comments=formatAnalysis(analysis,reportMode,selectedQuarters);
 return ok(res,{comments,analysis,rowComments,model:parsed?model:`${model} (dự phòng do AI trả JSON không hợp lệ)`,year,department:department.name,reportMode,selectedQuarters,
  analyzedRows:dataRows.length,totalRows:rows.length,rowOffset,rateLimit:call.rateLimit||null});
}
