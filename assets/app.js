import { initEntryExcelImport } from './month_excel.js?v=2.5.0';
import { downloadAnnualXlsx } from './xlsx_export.js?v=2.5.1';
const $ = id => document.getElementById(id);
const safe = (s) => String(s ?? '').replace(/[&<>"']/g, ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const state = {user:null,catalog:null,view:'dashboard',report:null,annualRows:[],annualSeries:[],annualTargetItems:[],annualTargets:new Map(),loading:false,annualAIbusy:false,annualAIResult:null,annualRowAIComments:[]};
const roleLabel = {admin:'Quản trị hệ thống',qlcl_manager:'Quản lý QLCL',department:'Nhân viên khoa/phòng'};
const statusLabel={NOT_STARTED:'Chưa nhập',DRAFT:'Bản nháp',SUBMITTED:'Đã gửi',APPROVED:'Đã duyệt',RETURNED:'Cần chỉnh sửa'};
const statusColor={NOT_STARTED:'tag-muted',DRAFT:'tag-yellow',SUBMITTED:'tag-blue',APPROVED:'tag-green',RETURNED:'tag-red'};
const titles={dashboard:['Tổng quan hệ thống','Theo dõi tiến độ nhập liệu các khoa/phòng','CHỈ SỐ CHẤT LƯỢNG'],entry:['Nhập báo cáo','Nhập chỉ số thuộc đơn vị phụ trách theo kỳ','NHẬP DỮ LIỆU'],history:['Báo cáo đã nhập','Theo dõi trạng thái báo cáo theo kỳ','TRA CỨU BÁO CÁO'],annual:['Tổng hợp chỉ số năm','Bảng chỉ số theo chu kỳ báo cáo của từng đơn vị','PHÂN TÍCH & TỔNG HỢP'],departments:['Quản lý khoa/phòng','Tạo, cập nhật và ngưng sử dụng đơn vị','QUẢN TRỊ HỆ THỐNG'],employees:['Quản lý nhân viên','Hồ sơ nhân viên và tài khoản tự động','QUẢN TRỊ NHÂN SỰ'],users:['Tài khoản & phân quyền','Quản lý người dùng và đơn vị phụ trách','QUẢN TRỊ HỆ THỐNG']};
let toaster;
let refreshEntryExcel = () => {};
let previousEntryDepartment = '';
// Chỉ giữ mã khôi phục ngắn hạn trong RAM của tab, không lưu localStorage/cookie.
let recoveryResetToken=null;
function toast(msg,err=false){const t=$('toast');t.textContent=msg;t.className='toast show'+(err?' error':'');clearTimeout(toaster);toaster=setTimeout(()=>t.classList.remove('show'),4600);}
async function api(path,options={}){
 let response;try{response=await fetch('/api/'+path,{credentials:'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',...options});}
 catch{const error=Error('Không thể kết nối đến máy chủ.');error.status=0;throw error;}
 let data={};
 try{data=await response.json();}
 catch{
  const error=Error(response.status===413
   ?'Máy chủ từ chối kích thước yêu cầu (HTTP 413). Hệ thống sẽ tự chia nhỏ dữ liệu và thử lại.'
   :'Máy chủ trả về dữ liệu không hợp lệ (HTTP '+response.status+').');
  error.status=response.status;throw error;
 }
 if(!response.ok){
  if(response.status===401&&state.user){state.user=null;showLogin();}
  if(data.code==='PASSWORD_CHANGE_REQUIRED'){showChangePassword();}
  const error=Error(data.error||'Lỗi yêu cầu ('+response.status+')');error.status=response.status;throw error;
 }
 return data;
}
function qs(params){return new URLSearchParams(params).toString()}
function status(s){return `<span class="tag ${statusColor[s]||'tag-muted'}">${statusLabel[s]||safe(s)}</span>`}
function departments(){return state.catalog?.departments||[]}
function indicators(dept,cycle){return (state.catalog?.indicators||[]).filter(i=>i.department_code===dept&&(!cycle||i.period_type===cycle))}
function items(id){return state.catalog.items.filter(x=>String(x.indicator_id)===String(id))}
function fields(id){return state.catalog.fields.filter(x=>String(x.indicator_id)===String(id))}
// Chỉ số 7 và 8 dùng một ngưỡng chung để đánh giá tất cả khoa/phòng trong chỉ số.
function isSharedDepartmentTargetIndicator(code){const match=String(code??'').match(/\d+/);return !!match&&[7,8].includes(Number(match[0]));}
function currentYear(){return Number($('year').value)}
function currentMonth(){return Number($('month').value)}
function currentPeriodNo(){return Number($('month').value)||1;}
function periodTypeLabel(type){return type==='QUARTER'?'Theo quý':type==='YEAR'?'Theo năm':'Hằng tháng';}
function setPeriodNumberOptions(type,view=state.view){
 const select=$('month'),label=$('periodLabel');
 const old=Number(select.value)||1;
 const previousType=select.dataset.periodType||'MONTH';
 const mappedOld=type==='QUARTER'&&previousType==='MONTH'?Math.ceil(old/3):type==='MONTH'&&previousType==='QUARTER'?(old-1)*3+1:old;
 const count=type==='QUARTER'?4:12;
 select.innerHTML=Array.from({length:count},(_,i)=>`<option value="${i+1}">${type==='QUARTER'?'Quý':'Tháng'} ${i+1}</option>`).join('');
 select.value=String(mappedOld>=1&&mappedOld<=count?mappedOld:1);
 select.dataset.periodType=type;
 const visible=['dashboard','entry'].includes(view)&&!(view==='entry'&&type==='YEAR');
 label.textContent=type==='QUARTER'?'Quý':'Tháng';
 label.hidden=!visible;select.hidden=!visible;
}
function syncEntryCycleOptions(preferredType=null){
 const code=$('entryDepartment').value;
 const available=['MONTH','QUARTER','YEAR'].filter(type=>indicators(code,type).length>0);
 const types=available.length?available:['MONTH'];
 const previous=preferredType||$('entryCycle').value;
 $('entryCycle').innerHTML=types.map(type=>`<option value="${type}">${periodTypeLabel(type)}</option>`).join('');
 $('entryCycle').value=types.includes(previous)?previous:types[0];
 setPeriodNumberOptions($('entryCycle').value,'entry');
}
function syncDashboardPeriodOptions(){setPeriodNumberOptions('MONTH','dashboard');}
function manager(){return ['admin','qlcl_manager'].includes(state.user?.role)}
function setSelectOptions(id){const sel=$(id);const current=sel.value;sel.innerHTML=departments().map(d=>`<option value="${safe(d.code)}">${safe(d.name)}</option>`).join('');if(departments().some(x=>x.code===current))sel.value=current;else if(state.user?.department_code && departments().some(x=>x.code===state.user.department_code))sel.value=state.user.department_code;}
// Form nhân viên phải gửi departments.id (số), không phải departments.code (ví dụ KHTH).
// Những form báo cáo/tài khoản khác vẫn dùng mã khoa/phòng (code) như trước.
function setEmployeeDepartmentOptions(){
 const sel=$('employeeDepartment');
 const previous=sel.value;
 sel.innerHTML='<option value="">— Chọn khoa/phòng —</option>'+departments().map(d=>`<option value="${safe(d.id)}">${safe(d.name)}</option>`).join('');
 const selected=departments().find(d=>String(d.id)===previous||d.code===previous);
 if(selected)sel.value=String(selected.id);
}

function showLogin(){recoveryResetToken=null;$('forgotScreen').hidden=true;$('app').hidden=true;$('changePasswordScreen').hidden=true;$('loginScreen').hidden=false;document.body.classList.remove('mobile-open');}
function resetForgotVerify(){
 recoveryResetToken=null;
 $('forgotForm').hidden=false;$('forgotResetForm').hidden=true;
 $('forgotFeedback').hidden=true;$('forgotLast4').value='';
 $('forgotNewPassword').value='';$('forgotConfirmPassword').value='';
}
function showForgot(){showLogin();$('loginScreen').hidden=true;$('forgotScreen').hidden=false;$('forgotUsername').value=$('loginUsername').value.trim();resetForgotVerify();}
function showChangePassword(){ $('forgotScreen').hidden=true;$('app').hidden=true;$('loginScreen').hidden=true;$('changePasswordScreen').hidden=false;document.body.classList.remove('mobile-open');}
function showApp(){ $('forgotScreen').hidden=true;$('app').hidden=false;$('loginScreen').hidden=true;$('changePasswordScreen').hidden=true;}
// Mặc định năm hiện tại theo ngày trên máy người dùng; vẫn cho đổi năm.
function setDefaultReportYear(){
 const yearSelect=$('year');
 const nowYear=new Date().getFullYear();
 if(!Array.from(yearSelect.options).some(option=>Number(option.value)===nowYear)){
  const option=document.createElement('option');
  option.value=String(nowYear);
  option.textContent=`Năm ${nowYear}`;
  yearSelect.appendChild(option);
 }
 yearSelect.value=String(nowYear);
}
async function bootstrap(){
 setDefaultReportYear();
 for(let i=1;i<=12;i++){$('month').insertAdjacentHTML('beforeend',`<option value="${i}">Tháng ${i}</option>`)}
 $('month').value='1';
 try{const x=await api('auth');if(!x.user)throw Error('Vui lòng đăng nhập');state.user=x.user;if(state.user.must_change_password)showChangePassword();else await loadApp();}
 catch(e){showLogin(); if(!/đăng nhập/i.test(e.message))toast(e.message,true);}
}
async function loadApp(){
 const d=await api('catalog?'+qs({year:currentYear()}));state.catalog=d;state.user=d.user;
 $('userName').textContent=state.user.full_name;$('userRole').textContent=roleLabel[state.user.role]||state.user.role;
 $('userAvatar').textContent=(state.user.full_name||'A').trim().charAt(0).toUpperCase();
 for(const id of ['userNav','departmentNav','employeeNav'])$(id).hidden=state.user.role!=='admin';
 for(const id of ['entryDepartment','historyDepartment','annualDepartment','newDepartment'])setSelectOptions(id);
 if(!manager()){
   for(const id of ['entryDepartment','historyDepartment','annualDepartment']) $(id).disabled=true;
 }
 if($('yearPill'))$('yearPill').textContent=`● NĂM ${currentYear()}`;
 showApp();await navigate('dashboard');
}
async function navigate(view){
 if(['users','departments','employees'].includes(view)&&state.user?.role!=='admin'){toast('Chỉ Admin có quyền này',true);return;}
 if(view!=='annual')$('targetModal').hidden=true;
 state.view=view;
 document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!=='view-'+view);
 document.querySelectorAll('.nav-link').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
 $('pageTitle').textContent=titles[view][0];$('pageSubtitle').textContent=titles[view][1];$('pageEyebrow').textContent=titles[view][2];$('pageCrumb').textContent=titles[view][0];
 if(view==='entry')syncEntryCycleOptions();
 else if(view==='dashboard')syncDashboardPeriodOptions();
 else {$('periodLabel').hidden=true;$('month').hidden=true;}
 $('year').hidden=['users','departments','employees'].includes(view);
 document.body.classList.remove('mobile-open');
 try{
  if(view==='dashboard')await loadDashboard();
  if(view==='entry')await loadEntry();
  if(view==='history')await loadHistory();
  if(view==='annual')await loadAnnual();
  if(view==='users')await loadUsers();
  if(view==='departments')await loadDepartments();
  if(view==='employees')await loadEmployees();
 }catch(e){toast(e.message,true);}
}
async function loadDashboard(){
 const year=currentYear(), month=currentMonth();
 $('dashboardPeriodText').textContent=`Số liệu tháng ${month}/${year} · CSKH theo quý Q${Math.ceil(month/3)}`;
 const d=await api('overview?'+qs({year,month}));
 let rows=d.departments.filter(x=>Number(x.expected)>0).map(x=>({...x,hasYearDefinition:true}));
 const historical=year<2027;

 // Với năm 2026, lấy danh sách đơn vị theo bộ chỉ số năm 2027 để không bỏ sót
 // khoa/phòng chưa có cấu hình riêng; số liệu và trạng thái vẫn lấy theo năm 2026.
 // expected ưu tiên cấu hình năm 2026, nếu chưa có thì dùng số ô của danh mục 2027.
 if(historical){
  const reference=await api('overview?'+qs({year:2027,month}));
  const currentByCode=new Map(d.departments.map(x=>[String(x.code),x]));
  const referenceRows=reference.departments.filter(x=>Number(x.expected)>0);
  const referenceCodes=new Set(referenceRows.map(x=>String(x.code)));
  rows=referenceRows.map(ref=>{
   const actual=currentByCode.get(String(ref.code));
   return {...ref,...(actual||{}),
    expected:Number(actual?.expected||0)>0?Number(actual.expected):Number(ref.expected||0),
    entered:actual?Number(actual.entered):0,
    status:actual?.status||'NOT_STARTED',
    hasYearDefinition:Number(actual?.expected||0)>0||Number(ref.expected||0)>0};
  });
  // Nếu có đơn vị chỉ được cấu hình trong năm cũ, vẫn giữ trong danh sách.
  for(const r of d.departments){
   if(Number(r.expected)>0&&!referenceCodes.has(String(r.code))){
    rows.push({...r,hasYearDefinition:true});
   }
  }
 }

 const sent=rows.filter(x=>['SUBMITTED','APPROVED'].includes(x.status)).length;
 const draft=rows.filter(x=>x.status==='DRAFT'||x.status==='RETURNED').length;
 const expected=rows.reduce((s,x)=>s+Number(x.expected||0),0);
 const entered=rows.reduce((s,x)=>s+Number(x.entered||0),0);
 $('kpiDepartments').textContent=rows.length;
 $('kpiSubmitted').textContent=historical?`${sent}/${rows.length}`:sent;
 $('kpiDraft').textContent=draft;
 $('kpiPercent').textContent=historical
   ? (rows.length?Math.round(sent/rows.length*100):0)+'%'
   : (expected?Math.min(100,Math.round(entered/expected*100)):0)+'%';
 $('dashboardPercentLabel').textContent=historical?'Tỷ lệ đơn vị đã gửi':'Tỷ lệ dữ liệu đã nhập';
 $('dashboardPercentDesc').textContent=historical?'Tính theo số khoa/phòng theo dõi':'Tính theo số ô cần nhập';
 $('dashboardDepartmentDesc').textContent=historical?'Đơn vị tham chiếu danh mục 2027':'Có chỉ số báo cáo theo tháng/quý';
 $('dashboardSubmittedDesc').textContent=historical?'Đã gửi hoặc duyệt trên tổng số đơn vị':'Đã gửi hoặc đã phê duyệt';
 $('dashboardScopeNote').textContent=historical
  ? 'Năm '+year+': ưu tiên bộ chỉ số có hiệu lực riêng của năm 2026; đơn vị chưa có bộ chỉ số riêng sử dụng danh mục hiệu lực năm 2027 làm biểu mẫu tham chiếu. Các đơn vị báo cáo tháng được tính theo tháng '+month+'; CSKH được tính theo quý Q'+Math.ceil(month/3)+'.'
  : `Bộ phận Chăm sóc khách hàng được tính theo báo cáo quý Q${Math.ceil(month/3)}; các khoa/phòng khác được tính theo tháng ${month}.`;
 $('progressBody').innerHTML=rows.map(r=>{
  if(!r.hasYearDefinition){
   return `<tr><td>${safe(r.name)}</td><td>Chưa cấu hình ${year}</td><td>—</td><td><span class="tag tag-muted">Chưa có biểu mẫu ${year}</span></td><td>—</td></tr>`;
  }
  const pc=r.expected?Math.min(100,Math.round(Number(r.entered)/Number(r.expected)*100)):0;
  const periodHint=r.progress_period_type==='QUARTER'?`Quý ${r.progress_period_no}`:`Tháng ${r.progress_period_no}`;
  return `<tr><td>${safe(r.name)}</td><td>${r.entered}/${r.expected} ô<small class="progress-period-hint">${periodHint}</small></td><td><div class="progress-cell"><div class="progress"><span style="width:${pc}%"></span></div><b>${pc}%</b></div></td><td>${status(r.status)}</td><td><button class="mini-btn" data-go-dept="${safe(r.code)}">Chi tiết →</button></td></tr>`;
 }).join('')||'<tr><td colspan="5" class="empty">Chưa có đơn vị báo cáo theo kỳ đã chọn</td></tr>';
}
function entryParams(){
 const period_type=$('entryCycle').value;
 const period_no=period_type==='YEAR'?0:currentPeriodNo();
 return {department_code:$('entryDepartment').value,year:currentYear(),period_type,period_no,...(period_type==='MONTH'?{month:period_no}:period_type==='QUARTER'?{quarter:period_no}:{})};
}
async function loadEntry(){
 const p=entryParams();previousEntryDepartment=p.department_code;const inds=indicators(p.department_code,p.period_type);
 $('entryActions').hidden=!inds.length;
 if(!inds.length){$('reportState').innerHTML=status('NOT_STARTED');$('entryContent').innerHTML='<div class="empty-state panel">Đơn vị này không có chỉ số trong kỳ báo cáo đã chọn.</div>';refreshEntryExcel();return;}
 $('entryContent').innerHTML='<div class="empty-state panel">Đang tải dữ liệu từ Neon...</div>';
 const r=await api('report?'+qs(p));state.report=r;
 const valMap=new Map(r.values.map(v=>[`${v.item_id}:${v.field_id}`,v.value_number??v.value_text??'']));
 const noteMap=new Map(r.notes.map(n=>[String(n.item_id),n.note_text]));
 const locked=['SUBMITTED','APPROVED'].includes(r.report?.status);
 $('reportState').innerHTML=status(r.report?.status||'NOT_STARTED');
 $('entryContent').innerHTML=inds.map(i=>{
  const fs=fields(i.id);const its=items(i.id);
  const thead=fs.map(f=>`<th>${safe(formatIndicatorFieldLabel(i.code,f.label,f.data_type,f.field_key))}</th>`).join('');
  const rows=its.map(it=>{
    const controls=fs.map(f=>{
      const value=valMap.get(`${it.id}:${f.id}`)??'';
      const rawValue=String(value??'');
      const displayValue=formatEntryInputValue(i.code,rawValue,f.data_type,f.field_key);
      const calculated=f.value_source==='CALCULATED';
      const meta=f.data_type==='TEXT'?{unit:''}:indicatorDisplayMeta(i.code,f.field_key);
      const props=`data-indicator="${i.id}" data-indicator-code="${safe(i.code)}" data-data-type="${safe(f.data_type||'NUMBER')}" data-original-value="${safe(rawValue)}" data-display-value="${safe(displayValue)}" data-item="${it.id}" data-field="${f.id}" data-field-key="${safe(f.field_key)}" ${calculated?'data-calculated="true"':''}`;
      const input=`<input ${props} ${calculated?'readonly title="Tự động tính từ số mẫu bị từ chối và tổng mẫu"':''} ${locked?'disabled':''} type="${f.data_type==='TEXT'?'text':'number'}" ${f.data_type==='TEXT'?'':'step="'+(meta.decimals===0?'1':'any')+'"'} value="${safe(displayValue)}" aria-label="${safe(i.title)} - ${safe(it.label)} - ${safe(formatIndicatorFieldLabel(i.code,f.label,f.data_type,f.field_key))}" placeholder="${calculated?'Tự tính':'—'}">`;
      const control=meta.unit?`<div class="entry-value-wrap">${input}<span class="entry-unit">${safe(meta.unit)}</span></div>`:input;
      return `<td>${control}</td>`;
    }).join('');

    return `<tr><td class="row-label">${safe(it.label)}</td>${controls}<td><input ${locked?'disabled':''} type="text" class="note-input" data-note-indicator="${i.id}" data-note-item="${it.id}" value="${safe(noteMap.get(String(it.id))||'')}" placeholder="Ghi chú (nếu có)"></td></tr>`;
  }).join('');
  const periodText=p.period_type==='YEAR'?'Báo cáo theo năm':p.period_type==='QUARTER'?`Báo cáo quý ${p.period_no}`:`Báo cáo tháng ${p.period_no}`;
  return `<div class="panel indicator-card"><div class="indicator-header"><span class="indicator-num">CHỈ SỐ ${safe(i.code)}</span><div><h3>${safe(i.title)}</h3><p>${safe(i.department_name)} · ${periodText}</p></div></div><div class="table-scroll"><table class="data-table entry-table"><thead><tr><th>Đơn vị / Hạng mục</th>${thead}<th>Ghi chú</th></tr></thead><tbody>${rows}</tbody></table></div><div class="indicator-meta">${its.length} dòng theo dõi · ${fs.length} trường dữ liệu · Nhập số thập phân bằng dấu chấm.</div></div>`;
 }).join('');
 $('saveBtn').hidden=locked;$('submitBtn').hidden=locked;
 $('reopenBtn').hidden=!locked||!manager();
 refreshCalculatedRatios();
 updateEntryCounter();
 refreshEntryExcel();
}
// Tỷ lệ từ chối mẫu (chỉ số 19) luôn bằng (tử số / mẫu số) * 100; làm tròn 2 chữ số.
// Chỉ hiện xem trước tại trình duyệt; Neon tự tính và lưu bằng trigger SQL.
function refreshCalculatedRatios(){
 for(const row of document.querySelectorAll('#entryContent tbody tr')){
  const out=row.querySelector('input[data-field-key="rejected_pct"][data-calculated="true"]');
  if(!out)continue;
  const numerator=row.querySelector('input[data-field-key="rejected_samples"]');
  const denominator=row.querySelector('input[data-field-key="total_samples"]');
  if(!numerator||!denominator||numerator.value.trim()===''||denominator.value.trim()===''){
   out.value='';continue;
  }
  const a=Number(numerator.value),b=Number(denominator.value);
  out.value=Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>0&&a<=b
   ?(Math.round((a*100/b)*100)/100).toFixed(2):'';
 }
}
function updateEntryCounter(){
 const inputs=[...document.querySelectorAll('#entryContent input[data-field]:not([data-calculated])')];
 const done=inputs.filter(x=>x.value.trim()!=='').length;
 const p=entryParams();const periodLabel=p.period_type==='MONTH'?`Tháng ${p.period_no}`:p.period_type==='QUARTER'?`Quý ${p.period_no}`:'Năm';
 $('entryCounter').textContent=`${done}/${inputs.length} ô cần nhập · ${periodLabel} ${currentYear()}`;
}
async function saveReport(action){
 const p=entryParams();
 const entries=[...document.querySelectorAll('#entryContent input[data-field]:not([data-calculated])')].map(x=>({indicator_id:Number(x.dataset.indicator),item_id:Number(x.dataset.item),field_id:Number(x.dataset.field),value:getEntryInputValue(x)}));
 const notes=[...document.querySelectorAll('#entryContent input[data-note-item]')].map(x=>({indicator_id:Number(x.dataset.noteIndicator),item_id:Number(x.dataset.noteItem),text:x.value}));
 if(action==='submit'&&!confirm('Gửi báo cáo và khóa chỉnh sửa? Bạn chỉ có thể sửa khi người quản lý mở lại.'))return;
 const s=$('saveBtn'),t=$('submitBtn');s.disabled=t.disabled=true;
 try{const result=await api('report',{method:'POST',body:JSON.stringify({...p,entries,notes,action})});refreshEntryExcel.markSaved?.(p);toast(result.message);await loadEntry();}catch(e){toast(e.message,true);}finally{s.disabled=t.disabled=false;}
}
async function reopen(){
 if(!confirm('Mở lại báo cáo đã gửi để cho phép chỉnh sửa?'))return;
 try{const x=await api('report',{method:'POST',body:JSON.stringify({...entryParams(),action:'return'})});toast(x.message);await loadEntry();}catch(e){toast(e.message,true);}
}
async function loadHistory(){
 const code=$('historyDepartment').value;
 const r=await api('annual?'+qs({department_code:code,year:currentYear()}));
 const lookup=new Map(r.statuses.map(x=>[`${x.period_type}:${x.period_no}`,x]));
 const periods=[];
 if(indicators(code,'MONTH').length)periods.push(...Array.from({length:12},(_,i)=>({type:'MONTH',no:i+1,label:`Tháng ${i+1}/${currentYear()}`})));
 if(indicators(code,'QUARTER').length)periods.push(...Array.from({length:4},(_,i)=>({type:'QUARTER',no:i+1,label:`Quý ${i+1}/${currentYear()}`})));
 if(indicators(code,'YEAR').length)periods.push({type:'YEAR',no:0,label:`Báo cáo năm ${currentYear()}`});
 $('historyBody').innerHTML=periods.map(p=>{const v=lookup.get(`${p.type}:${p.no}`);return `<tr><td>${safe(p.label)}</td><td>${v?new Date(v.updated_at).toLocaleDateString('vi-VN'):'—'}</td><td>${status(v?.status||'NOT_STARTED')}</td><td><button class="mini-btn" data-go-period="${p.type}" data-go-month="${p.no}">Xem / Nhập →</button></td></tr>`}).join('');
}
function compactNumber(v){if(v===null||v===undefined||v==='')return '—';const n=Number(v);return Number.isFinite(n)?n.toLocaleString('vi-VN',{maximumFractionDigits:6}):String(v)}
// Đơn vị và quy tắc hiển thị dùng chung cho ô nhập, bảng tổng hợp năm và biểu đồ.
function indicatorDisplayMeta(code,fieldKey=null){
 const match=String(code??'').match(/\d+/);
 const number=match?Number(match[0]):NaN;
 // Chỉ số 19 nhập tử số/mẫu số theo số mẫu; chỉ trường rejected_pct mới là phần trăm.
 if(number===19&&['rejected_samples','total_samples'].includes(String(fieldKey||'')))return {unit:'Mẫu',decimals:0,isPercent:false};
 if(number===1)return {unit:'Lượt khám',decimals:0,isPercent:false};
 if(number===2)return {unit:'Ngày',decimals:2,isPercent:false};
 if(number===18)return {unit:'Phút',decimals:2,isPercent:false};
 if(number>=3&&number<=21)return {unit:'%',decimals:2,isPercent:true};
 return {unit:'',decimals:2,isPercent:false};
}
function formatIndicatorValue(code,value,fieldKey=null){
 if(value===null||value===undefined||value==='')return '—';
 const number=Number(value);
 if(!Number.isFinite(number))return String(value);
 const meta=indicatorDisplayMeta(code,fieldKey);
 const formatted=number.toLocaleString('vi-VN',{minimumFractionDigits:meta.decimals,maximumFractionDigits:meta.decimals});
 return meta.isPercent?`${formatted}%`:formatted;
}
function formatIndicatorFieldLabel(code,label,dataType='NUMBER',fieldKey=null){
 const raw=String(label??'').trim();
 if(dataType!=='NUMBER')return raw||'—';
 const unit=indicatorDisplayMeta(code,fieldKey).unit;
 if(!unit)return raw||'—';
 if(!raw||/^(giá trị|gia tri|value)$/i.test(raw))return `Giá trị (${unit})`;
 if(raw.toLowerCase().endsWith(`(${unit.toLowerCase()})`))return raw;
 if(unit==='%'&&raw.includes('%'))return raw;
 if(unit!=='%'&&raw.toLowerCase().includes(unit.toLowerCase()))return raw;
 return `${raw} (${unit})`;
}
// Giá trị trong ô nhập được làm tròn để dễ đọc; giá trị gốc vẫn được giữ trong data-original-value.
function formatEntryInputValue(code,value,dataType='NUMBER',fieldKey=null){
 if(value===null||value===undefined||value==='')return '';
 if(dataType==='TEXT')return String(value);
 const number=Number(value);
 if(!Number.isFinite(number))return String(value);
 return number.toFixed(indicatorDisplayMeta(code,fieldKey).decimals);
}
function setEntryInputValue(node,rawValue){
 if(!node)return;
 const raw=String(rawValue??'');
 const display=formatEntryInputValue(node.dataset.indicatorCode,raw,node.dataset.dataType||'NUMBER',node.dataset.fieldKey);
 node.value=display;
 node.dataset.originalValue=raw;
 node.dataset.displayValue=display;
 delete node.dataset.dirty;
}
function getEntryInputValue(node){
 const current=node.value.trim();
 return node.dataset.dirty==='true'?current:(node.dataset.originalValue??current);
}
function normalizeEntryInput(node){
 if(!node||node.dataset.dataType==='TEXT'||node.dataset.calculated==='true')return;
 const current=node.value.trim();
 if(!current)return;
 const number=Number(current);
 if(!Number.isFinite(number))return;
 node.value=number.toFixed(indicatorDisplayMeta(node.dataset.indicatorCode,node.dataset.fieldKey).decimals);
}
// Quy tắc tổng hợp được yêu cầu cho báo cáo tháng:
// - Quý: trung bình cộng ĐỦ ba tháng liên tiếp.
// - Năm: trung bình cộng ĐỦ bốn quý.
// Giá trị 0 được xem là dữ liệu hợp lệ. Không làm tròn trước khi tính năm.
function averageIfComplete(values, requiredCount){
 if(values.length!==requiredCount)return null;
 const parsed=[];
 for(const value of values){
  if(value===null||value===undefined||String(value).trim()==='')return null;
  const number=Number(value);
  if(!Number.isFinite(number))return null;
  parsed.push(number);
 }
 return parsed.reduce((sum,value)=>sum+value,0)/requiredCount;
}
function quarterlyAverages(monthly){
 return [0,1,2,3].map(q=>averageIfComplete(monthly.slice(q*3,q*3+3),3));
}
// Đánh giá tạm tính dùng mọi quý đã đủ 3 tháng; quý trống không bị coi là 0.
function averageAvailable(values){
 const parsed=values.map(parseAnnualNumeric).filter(v=>v!==null);
 return parsed.length?{value:parsed.reduce((sum,v)=>sum+v,0)/parsed.length,count:parsed.length}:null;
}
function percentageText(difference,base){
 if(Math.abs(base)<1e-12)return null;
 return `${Math.abs(difference/Math.abs(base)*100).toLocaleString('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
}
function evaluateAnnualTarget(values,target,sourceLabel='TB quý',indicatorCode=null,fieldKey=null){
 const available=Array.isArray(values)?averageAvailable(values):null;
 if(!available){
  const missingText=sourceLabel==='Giá trị năm'?'Chưa có số liệu năm':'Chưa có quý đủ dữ liệu';
  const missingDetail=sourceLabel==='Giá trị năm'?'Chưa nhập số liệu năm':'Cần ít nhất 1 quý đủ 3 tháng';
  return {status:'pending',text:missingText,detail:missingDetail,exportText:missingText};
 }
 const avg=available.value;
 const formattedAverage=formatIndicatorValue(indicatorCode,avg,fieldKey);
 const formatDifference=value=>formatIndicatorValue(indicatorCode,value,fieldKey);
 const detail=sourceLabel==='Giá trị năm'
  ?`${sourceLabel}: ${formattedAverage}`
  :`${sourceLabel} ${available.count}/4 quý: ${formattedAverage}`;
 if(!target||target.comparison==='UNSET'||target.target_min===null||target.target_min===undefined){
  return {status:'pending',text:'Chưa cấu hình mục tiêu',detail,exportText:`Chưa cấu hình mục tiêu (${detail})`};
 }
 const min=Number(target.target_min),max=target.target_max===null||target.target_max===undefined?null:Number(target.target_max);
 if(!Number.isFinite(min)||(target.comparison==='BETWEEN'&&!Number.isFinite(max))){
  return {status:'pending',text:'Mục tiêu không hợp lệ',detail,exportText:`Mục tiêu không hợp lệ (${detail})`};
 }
 const equal=Math.abs(avg-min)<=1e-9;
 let status='fail',text='Chưa đạt';
 if(target.comparison==='GTE'){
  if(avg>=min){status='pass';text=equal?'Đạt đúng mục tiêu':`Đạt · vượt ${percentageText(avg-min,min)||formatDifference(avg-min)}`;}
  else text=`Chưa đạt · thiếu ${percentageText(min-avg,min)||formatDifference(min-avg)}`;
 }else if(target.comparison==='LTE'){
  if(avg<=min){status='pass';text=equal?'Đạt đúng ngưỡng':`Đạt · thấp hơn ngưỡng ${percentageText(min-avg,min)||formatDifference(min-avg)}`;}
  else text=`Chưa đạt · vượt ngưỡng ${percentageText(avg-min,min)||formatDifference(avg-min)}`;
 }else if(target.comparison==='EQ'){
  if(equal){status='pass';text='Đạt đúng mục tiêu';}
  else text=avg>min?`Chưa đạt · cao hơn ${percentageText(avg-min,min)||formatDifference(avg-min)}`:`Chưa đạt · thấp hơn ${percentageText(min-avg,min)||formatDifference(min-avg)}`;
 }else if(target.comparison==='BETWEEN'){
  if(avg>=min&&avg<=max){status='pass';text='Đạt · trong khoảng mục tiêu';}
  else if(avg<min)text=`Chưa đạt · thiếu ${percentageText(min-avg,min)||formatDifference(min-avg)}`;
  else text=`Chưa đạt · vượt ngưỡng ${percentageText(avg-max,max)||formatDifference(avg-max)}`;
 }
 const exportText=`${text} (${detail})`;
 return {status,text,detail,exportText};
}
function normalizeTargetLabel(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
function findWholeHospitalItem(allItems){
 return allItems.find(item=>{
  const label=normalizeTargetLabel(item.label);
  return label==='toan vien'||label.startsWith('toan vien ');
 })||null;
}
function preferredTargetField(numericFields){
 if(!numericFields.length)return null;
 const score=field=>{
  const rawLabel=`${field.label||''} ${field.field_key||''}`;
  const label=normalizeTargetLabel(rawLabel);
  let value=0;
  if(rawLabel.includes('%'))value+=12;
  if(label.includes('hoan thanh'))value+=10;
  if(label.includes('ty le'))value+=9;
  if(label.includes('diem dat'))value+=7;
  if(label.includes('ket qua'))value+=4;
  return value;
 };
 return [...numericFields].sort((a,b)=>score(b)-score(a)||Number(a.sort_order||0)-Number(b.sort_order||0))[0];
}
function referenceAssessment(){
 return {status:'pending',text:'Tham khảo',detail:'Số liệu khoa/phòng chỉ tham khảo, không dùng để đánh giá mục tiêu toàn viện.',exportText:'Tham khảo'};
}
async function loadAnnual(){
 const code=$('annualDepartment').value;
 clearAnnualAIResult('Nhận xét AI chưa được tạo cho dữ liệu đang hiển thị.');
 const year=currentYear();
 const result=await api('annual?'+qs({year,department_code:code}));
 if(year!==currentYear()||code!==$('annualDepartment').value)return;
 const annualIndicators=indicators(code);
 // Nếu đơn vị chỉ có chỉ số theo quý/năm (như CSKH với chỉ số 7–8), bỏ hẳn T1–T12.
 // Nếu đơn vị có cả chỉ số tháng và quý, giữ tiêu đề tháng; các dòng quý sẽ gộp vùng tháng thành ô trống.
 const hasMonthlyIndicators=annualIndicators.some(i=>i.period_type==='MONTH');
 const annualColumnCount=hasMonthlyIndicators?21:9;
 state.annualHasMonthly=hasMonthlyIndicators;
 const monthHeaders=hasMonthlyIndicators?Array.from({length:12},(_,j)=>`<th>T${j+1}</th>`):[];
 $('annualHead').innerHTML=[
  '<th>Chỉ số / Khoa</th>','<th>Trường dữ liệu</th>',...monthHeaders,
  '<th>Q1</th>','<th>Q2</th>','<th>Q3</th>','<th>Q4</th>',
  '<th>Giá trị năm</th>','<th>Mục tiêu</th>','<th>Đánh giá tự động</th>'
 ].join('');
 const rec=new Map(result.values.map(v=>[`${v.item_id}:${v.field_id}:${v.period_type}:${v.period_no}`,v.value_number??v.value_text??'']));
 const targetRows=result.targets||[];
 const chosenTargets=new Map();
 const targetItems=[];
 const lines=[];
 const chartSeries=[];
 let html='';
 for(const i of annualIndicators){
  const allItems=items(i.id),allFields=fields(i.id);
  const numericFields=allFields.filter(f=>f.data_type==='NUMBER');
  const hospitalItem=findWholeHospitalItem(allItems);
  const indicatorTargetRows=targetRows.filter(t=>String(t.indicator_id)===String(i.id));
  const appliesToAllItems=isSharedDepartmentTargetIndicator(i.code);
  // Chỉ số 7 và 8: một mục tiêu được dùng chung cho mọi hạng mục/khoa phòng.
  // Các chỉ số còn lại: ưu tiên dòng Toàn viện; nếu không có thì dùng cấu hình đã chọn.
  let savedTarget=null;
  if(appliesToAllItems){
   savedTarget=indicatorTargetRows[0]||null;
  }else if(hospitalItem){
   savedTarget=indicatorTargetRows.find(t=>String(t.item_id)===String(hospitalItem.id))||null;
  }else{
   savedTarget=indicatorTargetRows[0]||null;
  }
  if(savedTarget)chosenTargets.set(String(i.id),savedTarget);
  const defaultItem=(appliesToAllItems&&savedTarget
    ?allItems.find(x=>String(x.id)===String(savedTarget.item_id))||hospitalItem||allItems[0]||null
    :hospitalItem||(
      savedTarget?allItems.find(x=>String(x.id)===String(savedTarget.item_id))||null:
      allItems.length===1?allItems[0]:null
    ));
  const defaultField=(savedTarget&&numericFields.some(f=>String(f.id)===String(savedTarget.field_id))
    ?numericFields.find(f=>String(f.id)===String(savedTarget.field_id))
    :null)||preferredTargetField(numericFields);
  const sourceItemId=appliesToAllItems?null:(savedTarget?.item_id??defaultItem?.id??null);
  const sourceFieldId=savedTarget?.field_id??(defaultField?.id??null);
  if(numericFields.length&&allItems.length){
   targetItems.push({
    indicatorId:String(i.id),indicatorCode:i.code,indicatorTitle:i.title,periodType:i.period_type,
    items:allItems.map(x=>({id:String(x.id),label:x.label})),
    fields:numericFields.map(x=>({id:String(x.id),label:formatIndicatorFieldLabel(i.code,x.label,x.data_type,x.field_key),fieldKey:x.field_key,sortOrder:x.sort_order})),
    hasHospitalItem:!!hospitalItem,
    appliesToAllItems,
    defaultItemId:defaultItem?String(defaultItem.id):'',
    defaultFieldId:defaultField?String(defaultField.id):'',
    sourceItemId:sourceItemId===null?'':String(sourceItemId),
    sourceFieldId:sourceFieldId===null?'':String(sourceFieldId)
   });
  }
  const targetConfig=targetItems.find(x=>x.indicatorId===String(i.id));
  html+=`<tr class="indicator-separator"><td colspan="${annualColumnCount}">Chỉ số ${safe(i.code)} — ${safe(i.title)} ${i.period_type==='YEAR'?'(theo năm)':i.period_type==='QUARTER'?'(nhập trực tiếp theo quý)':''}</td></tr>`;
  for(const item of allItems)for(const field of allFields){
   const displayFieldLabel=formatIndicatorFieldLabel(i.code,field.label,field.data_type,field.field_key);
   const monthly=Array.from({length:12},(_,j)=>rec.get(`${item.id}:${field.id}:MONTH:${j+1}`)??'');
   const monthlyDisplay=i.period_type==='MONTH'
      ?monthly.map(v=>v===''?'—':field.data_type==='NUMBER'?formatIndicatorValue(i.code,v,field.field_key):String(v))
      :Array(12).fill('—');
   const directQuarterValues=Array.from({length:4},(_,j)=>rec.get(`${item.id}:${field.id}:QUARTER:${j+1}`)??'');
   const quarterNumbers=field.data_type==='NUMBER'
      ?(i.period_type==='MONTH'?quarterlyAverages(monthly):i.period_type==='QUARTER'?directQuarterValues.map(v=>v===''?null:parseAnnualNumeric(v)):[null,null,null,null])
      :[null,null,null,null];
   const annualNumber=['MONTH','QUARTER'].includes(i.period_type)&&field.data_type==='NUMBER'
      ?averageIfComplete(quarterNumbers,4):null;
   const chosenTarget=chosenTargets.get(String(i.id))||null;
   const sourceItem=chosenTarget?.item_id??targetConfig?.sourceItemId??'';
   const sourceField=chosenTarget?.field_id??targetConfig?.sourceFieldId??'';
   const isSharedTarget=!!targetConfig?.appliesToAllItems&&field.data_type==='NUMBER'&&sourceField!==''&&String(field.id)===String(sourceField);
   const sharedRowTarget=isSharedTarget
     ?indicatorTargetRows.find(t=>String(t.item_id)===String(item.id)&&String(t.field_id)===String(field.id))||chosenTarget
     :null;
   const isTargetSource=isSharedTarget||(field.data_type==='NUMBER'&&sourceItem!==''&&sourceField!==''&&
     String(item.id)===String(sourceItem)&&String(field.id)===String(sourceField));
   const rowTarget=isSharedTarget?sharedRowTarget:(isTargetSource?chosenTarget:null);
   if(['MONTH','QUARTER'].includes(i.period_type)&&field.data_type==='NUMBER'){
    chartSeries.push({
     key:`${i.id}:${item.id}:${field.id}`,
     indicatorId:String(i.id),indicatorCode:String(i.code),indicatorTitle:String(i.title),periodType:i.period_type,
     itemId:String(item.id),itemLabel:String(item.label),
     fieldId:String(field.id),fieldLabel:displayFieldLabel,fieldKey:field.field_key,
     months:i.period_type==='MONTH'?monthly.map(v=>parseAnnualNumeric(v)):Array(12).fill(null),
     quarters:quarterNumbers,year:annualNumber,
     target:rowTarget
    });
   }
   const manuallyEnteredYear=rec.get(`${item.id}:${field.id}:YEAR:0`)??'';
   const quarters=i.period_type==='QUARTER'
      ?directQuarterValues.map(q=>q===''?'—':field.data_type==='NUMBER'?formatIndicatorValue(i.code,q,field.field_key):String(q))
      :quarterNumbers.map(q=>q===null?'—':formatIndicatorValue(i.code,q,field.field_key));
   const yearDisplay=i.period_type==='YEAR'
      ?(manuallyEnteredYear===''?'—':field.data_type==='NUMBER'?formatIndicatorValue(i.code,manuallyEnteredYear,field.field_key):String(manuallyEnteredYear))
      :(annualNumber===null?'—':formatIndicatorValue(i.code,annualNumber,field.field_key));
   // Cột Mục tiêu chỉ hiển thị khi dòng này thực sự có mục tiêu hợp lệ.
   // Không có mục tiêu hoặc dòng chỉ mang tính tham khảo thì để ô trống.
   let tar='',evaluation;
   if(field.data_type==='NUMBER'){
    if(isTargetSource){
     if(rowTarget&&rowTarget.comparison!=='UNSET'&&rowTarget.target_min!==null&&rowTarget.target_min!==undefined){
      const op={GTE:'≥',LTE:'≤',EQ:'=',BETWEEN:'Từ'}[rowTarget.comparison]||'';
      tar=rowTarget.comparison==='BETWEEN'?`${formatIndicatorValue(i.code,rowTarget.target_min,field.field_key)} – ${formatIndicatorValue(i.code,rowTarget.target_max,field.field_key)}`:`${op} ${formatIndicatorValue(i.code,rowTarget.target_min,field.field_key)}`;
     }
     if(i.period_type==='YEAR'){
      const yearValue=manuallyEnteredYear===''?null:parseAnnualNumeric(manuallyEnteredYear);
      evaluation=evaluateAnnualTarget(yearValue===null?[]:[yearValue],rowTarget,'Giá trị năm',i.code,field.field_key);
     }else{
      evaluation=evaluateAnnualTarget(quarterNumbers,rowTarget,i.period_type==='QUARTER'?'TB quý đã nhập':'TB quý',i.code,field.field_key);
     }
    }else{
     evaluation=referenceAssessment();
    }
   }else{
    evaluation={status:'pending',text:'Không áp dụng',detail:'Chỉ đánh giá trường dữ liệu số',exportText:'Không áp dụng'};
   }
   const row=[item.label,displayFieldLabel,...monthlyDisplay,...quarters,yearDisplay,tar,evaluation.exportText];
   const rowIndex=lines.length;
   lines.push([`Chỉ số ${i.code} - ${i.title}`, ...row]);
   const showMonthlyCells=hasMonthlyIndicators&&i.period_type==='MONTH';
   const monthPlaceholder=hasMonthlyIndicators&&!showMonthlyCells
     ?'<td colspan="12" class="annual-months-not-applicable" aria-label="Không áp dụng tháng"></td>':'';
   const visibleValues=showMonthlyCells?row.slice(2):row.slice(14);
   const assessmentIndex=showMonthlyCells?18:6;
   const dataCells=monthPlaceholder+visibleValues.map((v,index)=>{
    if(index===assessmentIndex)return `<td><span class="assessment-badge assessment-${evaluation.status}" title="${safe(evaluation.detail)}">${safe(evaluation.text)}</span><small class="assessment-detail">${safe(evaluation.detail)}</small><div class="annual-ai-row-comment" data-ai-row="${rowIndex}" hidden></div></td>`;
    return `<td>${safe(v)}</td>`;
   }).join('');
   html+=`<tr><td>${safe(item.label)}</td><td>${safe(displayFieldLabel)}</td>${dataCells}</tr>`;
  }
 }
 $('annualBody').innerHTML=html||`<tr><td colspan="${annualColumnCount}" class="empty">Không có dữ liệu chỉ số</td></tr>`;
 state.annualRows=lines;
 state.annualSource={year,departmentCode:code};
 state.annualSeries=chartSeries;
 state.annualTargetItems=targetItems;
 state.annualTargets=chosenTargets;
 $('targetSettings').hidden=!manager();
 syncAnnualChartFilters();
}
// --- Dashboard theo năm: vẽ SVG trực tiếp để không cần thư viện/CDN và không gọi API khác. ---
function parseAnnualNumeric(v){
 if(v===null||v===undefined||String(v).trim()==='')return null;
 const n=Number(v);
 return Number.isFinite(n)?n:null;
}
function chartNumber(value,indicatorCode,fieldKey=null){
 return formatIndicatorValue(indicatorCode,value,fieldKey);
}
function chartOptions(select, rows, previous){
 select.innerHTML=rows.map(r=>`<option value="${safe(r.value)}">${safe(r.label)}</option>`).join('');
 if(rows.some(r=>r.value===previous))select.value=previous;
 else if(rows.length)select.value=rows[0].value;
}
function uniqChartOptions(series, idKey, labelFn){
 const seen=new Set(),out=[];
 for(const s of series){
  if(seen.has(s[idKey]))continue;
  seen.add(s[idKey]);out.push({value:s[idKey],label:labelFn(s)});
 }
 return out;
}
// === v1.4: một khoa / tất cả khoa-hạng mục của cùng chỉ số và trường dữ liệu ===
const ANNUAL_ALL_ITEMS='__ALL_ITEMS__';
const ANNUAL_SERIES_COLORS=['#2563eb','#e34d47','#09996b','#9744d7','#e67819','#334155','#0d969d','#c04487','#6a7d19','#8e6a4e','#3b82f6','#a855f7'];
// Khoa Cấp cứu dùng màu vàng riêng; màu mục tiêu dùng đỏ để phân biệt rõ với dữ liệu thực tế.
const ANNUAL_EMERGENCY_COLOR='#C2185B';
const ANNUAL_TARGET_COLOR='#DC2626';
const ANNUAL_TARGET_TEXT_COLOR='#DC2626';
function isEmergencyChartItem(itemLabel){return String(itemLabel||'').toLocaleLowerCase('vi').includes('cấp cứu');}
function annualSeriesColor(i,itemLabel=''){if(isEmergencyChartItem(itemLabel))return ANNUAL_EMERGENCY_COLOR;return i<ANNUAL_SERIES_COLORS.length?ANNUAL_SERIES_COLORS[i]:`hsl(${Math.round((i*137.508)%360)} 65% 39%)`;}
function syncAnnualChartFilters(){
 const all=state.annualSeries||[];
 const selectedI=$('annualChartIndicator').value;
 const fallback=all.find(s=>(s.periodType==='QUARTER'?s.quarters:s.months).some(v=>v!==null))?.indicatorId||all[0]?.indicatorId;
 chartOptions($('annualChartIndicator'),uniqChartOptions(all,'indicatorId',s=>`Chỉ số ${s.indicatorCode} — ${s.indicatorTitle}`),selectedI||fallback);
 const byIndicator=all.filter(s=>s.indicatorId===$('annualChartIndicator').value);
 const itemOptions=uniqChartOptions(byIndicator,'itemId',s=>s.itemLabel);
 if(itemOptions.length>1)itemOptions.unshift({value:ANNUAL_ALL_ITEMS,label:`Tất cả khoa / hạng mục (${itemOptions.length})`});
 const previousItem=$('annualChartItem').value;
 const targetItem=byIndicator.find(s=>s.target)?.itemId;
 const itemFallback=itemOptions.some(x=>x.value===previousItem)?previousItem:(targetItem||previousItem);
 chartOptions($('annualChartItem'),itemOptions,itemFallback);
 const itemId=$('annualChartItem').value;
 const byItem=itemId===ANNUAL_ALL_ITEMS?byIndicator:byIndicator.filter(s=>s.itemId===itemId);
 const fieldOptions=uniqChartOptions(byItem,'fieldId',s=>s.fieldLabel);
 const previousField=$('annualChartField').value;
 const targetField=byItem.find(s=>s.target)?.fieldId;
 const fieldFallback=fieldOptions.some(x=>x.value===previousField)?previousField:(targetField||previousField);
 chartOptions($('annualChartField'),fieldOptions,fieldFallback);
 renderAnnualCharts();
}
function clearAnnualCharts(){
 $('annualAnalyticsYear').textContent=`Năm ${currentYear()}`;
 $('annualChartContext').textContent='Không có trường dữ liệu dạng số theo tháng hoặc quý cho đơn vị và năm đang chọn.';
 for(const id of ['annualStatMonths','annualStatQuarters','annualStatLatest','annualStatYear'])$(id).textContent='—';
 $('annualStatLatestNote').textContent='Chưa có dữ liệu';
 $('annualStatMonthsLabel').innerHTML='<svg class="ui-icon stat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#bvnk-icon-calendar-month"></use></svg>Tháng có dữ liệu';
 $('annualStatMonthsDesc').textContent='Trên tổng 12 tháng';
 $('annualStatQuartersLabel').innerHTML='<svg class="ui-icon stat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#bvnk-icon-calendar-quarter"></use></svg>Quý đã tính';
 $('annualStatQuartersDesc').textContent='Mỗi quý yêu cầu đủ 3 tháng';
 $('annualStatYearNote').textContent='Cần đủ 4 quý';
 $('annualStatLatestLabel').textContent='Kỳ gần nhất có số liệu';
 $('annualStatYearLabel').textContent='Giá trị năm';
 $('annualMonthBadge').textContent='0/12 tháng';
 $('annualQuarterBadge').textContent='0/4 quý';
 $('annualChartLegend').hidden=true;
 $('annualChartLegend').replaceChildren();
 $('annualChartHelp').hidden=true;
 $('annualChartsGrid').classList.remove('compare-all');
 $('annualMonthlyChart').innerHTML='<p class="annual-plot-empty">Chưa có dữ liệu để vẽ biểu đồ tháng.</p>';
 $('annualQuarterlyChart').innerHTML='<p class="annual-plot-empty">Chưa có dữ liệu để vẽ biểu đồ quý.</p>';
}
function selectedAnnualSeries(){
 const indicatorId=$('annualChartIndicator').value;
 const itemId=$('annualChartItem').value;
 const fieldId=$('annualChartField').value;
 return (state.annualSeries||[]).filter(s=>s.indicatorId===indicatorId && s.fieldId===fieldId &&
   (itemId===ANNUAL_ALL_ITEMS||s.itemId===itemId));
}
function renderAnnualCharts(){
 const selected=selectedAnnualSeries();
 if(!selected.length){clearAnnualCharts();return;}
 const multi=$('annualChartItem').value===ANNUAL_ALL_ITEMS;
 const representative=selected[0];
 const isQuarterly=representative.periodType==='QUARTER';
 const populated=selected.filter(s=>(isQuarterly?s.quarters:s.months).some(v=>v!==null));
 const mCount=Array.from({length:12},(_,i)=>selected.some(s=>s.months[i]!==null)).filter(Boolean).length;
 const qCount=Array.from({length:4},(_,i)=>selected.some(s=>s.quarters[i]!==null)).filter(Boolean).length;
 const recentIndex=Array.from({length:isQuarterly?4:12},(_,i)=>i).reverse().find(i=>selected.some(s=>(isQuarterly?s.quarters:s.months)[i]!==null));
 const latest=recentIndex===undefined?-1:recentIndex;
 $('annualAnalyticsYear').textContent=`Năm ${currentYear()}`;
 $('annualChartContext').textContent=`Chỉ số ${representative.indicatorCode} · ${representative.indicatorTitle} / ${multi?`Tất cả ${selected.length} khoa / hạng mục`:representative.itemLabel} / ${representative.fieldLabel}`;
 $('annualStatMonthsLabel').innerHTML=isQuarterly?'Chu kỳ tháng: không áp dụng':'<svg class="ui-icon stat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#bvnk-icon-calendar-month"></use></svg>Tháng có dữ liệu';
 $('annualStatMonths').textContent=isQuarterly?'—':`${mCount}/12`;
 $('annualStatMonthsDesc').textContent=isQuarterly?'Không áp dụng với chỉ số nhập theo quý':'Trên tổng 12 tháng';
 $('annualStatQuartersLabel').innerHTML='<svg class="ui-icon stat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#bvnk-icon-calendar-quarter"></use></svg>'+(isQuarterly?'Quý đã nhập':'Quý đã tính');
 $('annualStatQuarters').textContent=`${qCount}/4`;
 $('annualStatQuartersDesc').textContent=isQuarterly?'Số quý đã nhập trực tiếp':'Mỗi quý yêu cầu đủ 3 tháng';
 $('annualMonthBadge').textContent=isQuarterly?'Không áp dụng':`${mCount}/12 tháng`;
 $('annualQuarterBadge').textContent=`${qCount}/4 quý`;
 $('annualChartsGrid').classList.toggle('compare-all',multi);
 $('annualChartHelp').hidden=!multi;
 if(multi){
  $('annualStatLatestLabel').textContent=isQuarterly?'Khoa có dữ liệu quý gần nhất':'Khoa có dữ liệu kỳ gần nhất';
  $('annualStatYearLabel').textContent='Khoa đủ dữ liệu năm';
  const nLatest=latest<0?0:selected.filter(s=>(isQuarterly?s.quarters:s.months)[latest]!==null).length;
  $('annualStatLatest').textContent=latest<0?'—':`${nLatest}/${selected.length}`;
  $('annualStatLatestNote').textContent=latest<0?'Chưa có dữ liệu':`${isQuarterly?'Quý':'Tháng'} ${latest+1}/${currentYear()}`;
  const years=selected.filter(s=>s.year!==null).length;
  $('annualStatYear').textContent=`${years}/${selected.length}`;
  $('annualStatYearNote').textContent='Khoa / hạng mục đủ 4 quý';
 }else{
  const s=selected[0];
  $('annualStatLatestLabel').textContent=isQuarterly?'Quý gần nhất có số liệu':'Kỳ gần nhất có số liệu';
  $('annualStatYearLabel').textContent='Giá trị năm';
  $('annualStatLatest').textContent=latest<0?'—':chartNumber((isQuarterly?s.quarters:s.months)[latest],s.indicatorCode,s.fieldKey);
  $('annualStatLatestNote').textContent=latest<0?'Chưa có dữ liệu':`${isQuarterly?'Quý':'Tháng'} ${latest+1}/${currentYear()}`;
  $('annualStatYear').textContent=s.year===null?'—':chartNumber(s.year,s.indicatorCode,s.fieldKey);
  $('annualStatYearNote').textContent=s.year===null?'Chưa đủ 4 quý':'Trung bình của 4 quý';
 }
 const showTargets=$('annualShowTargets')?.checked!==false;
 const legend=$('annualChartLegend');
 const targetLegend=[];
 const seenTargetLegend=new Set();
 if(showTargets)selected.forEach((s,i)=>{
  const target=normalizeChartTarget(s.target);if(!target)return;
  const key=`${target.comparison}:${target.min}:${target.max??''}`;
  if(seenTargetLegend.has(key))return;
  seenTargetLegend.add(key);targetLegend.push({series:s,index:i,target});
 });
 const actualLegend=multi
  ?selected.map((s,i)=>{
    const hasData=(s.periodType==='QUARTER'?s.quarters:s.months).some(v=>v!==null);
    return `<span role="listitem" class="annual-legend-item"><i aria-hidden="true" style="--series-color:${annualSeriesColor(i,s.itemLabel)}"></i>${safe(s.itemLabel)}${hasData?'':'<small> (chưa có số liệu)</small>'}</span>`;
   }).join('')
  :`<span role="listitem" class="annual-legend-item"><i aria-hidden="true" style="--series-color:${isEmergencyChartItem(representative.itemLabel)?ANNUAL_EMERGENCY_COLOR:'#64748b'}"></i>Số liệu thực tế</span>`;
 const targetLegendHtml=targetLegend.map(({series:s,index,target})=>{
  const shared=isSharedDepartmentTargetIndicator(s.indicatorCode);
  const color=ANNUAL_TARGET_COLOR;
  const label=chartTargetDescription(target,s.indicatorCode,s.fieldKey);
  const name=shared?'Mục tiêu chung · ':multi?`Mục tiêu · ${s.itemLabel} · `:'';
  return `<span role="listitem" class="annual-legend-item annual-legend-target${target.comparison==='BETWEEN'?' annual-legend-range':''}"><i aria-hidden="true" style="--series-color:${color}"></i>${safe(name+label)}</span>`;
 }).join('');
 legend.hidden=!multi&&!targetLegend.length;
 legend.innerHTML=(multi?actualLegend:(targetLegend.length?actualLegend:''))+targetLegendHtml;
 const monthType=$('annualMonthChartType').value==='line'?'line':'bar';
 const quarterType=$('annualQuarterChartType').value==='line'?'line':'bar';
 $('annualMonthlyChart').innerHTML=isQuarterly
  ?'<p class="annual-plot-empty">Chỉ số này được nhập trực tiếp theo quý; không có số liệu theo tháng để vẽ biểu đồ.</p>'
  :makeAnnualMultiSvg(selected,Array.from({length:12},(_,i)=>`T${i+1}`),monthType,'month',multi,showTargets);
 $('annualQuarterlyChart').innerHTML=makeAnnualMultiSvg(selected,['Q1','Q2','Q3','Q4'],quarterType,'quarter',multi,showTargets);
 $('annualMonthlyChart').setAttribute('aria-label',isQuarterly?'Chỉ số nhập trực tiếp theo quý; không có biểu đồ tháng.':`Biểu đồ ${monthType==='bar'?'cột':'đường'} theo tháng của ${representative.indicatorTitle}; ${populated.length} khoa/hạng mục có dữ liệu. Không vẽ ô chưa nhập.`);
 $('annualQuarterlyChart').setAttribute('aria-label',`Biểu đồ ${quarterType==='bar'?'cột':'đường'} theo quý của ${representative.indicatorTitle}. ${isQuarterly?'Hiển thị trực tiếp số liệu quý đã nhập.':'Quý được tính trung bình từ 3 tháng.'}`);
}
// SVG tự vẽ: cột/đường thực tế kèm đường mục tiêu; ô rỗng không đổi thành 0.
function normalizeChartTarget(target){
 if(!target||!['GTE','LTE','EQ','BETWEEN'].includes(String(target.comparison||'').toUpperCase()))return null;
 const comparison=String(target.comparison).toUpperCase();
 const min=parseAnnualNumeric(target.target_min),max=parseAnnualNumeric(target.target_max);
 if(min===null||(comparison==='BETWEEN'&&(max===null||max<min)))return null;
 return {comparison,min,max:comparison==='BETWEEN'?max:null};
}
function chartTargetDescription(target,indicatorCode,fieldKey=null){
 if(!target)return '';
 if(target.comparison==='BETWEEN')return `Khoảng mục tiêu ${chartNumber(target.min,indicatorCode,fieldKey)} – ${chartNumber(target.max,indicatorCode,fieldKey)}`;
 const sign={GTE:'≥',LTE:'≤',EQ:'='}[target.comparison]||'';
 return `Mục tiêu ${sign} ${chartNumber(target.min,indicatorCode,fieldKey)}`;
}
function chartTargetEndLabel(target,indicatorCode,fieldKey=null){
 if(target.comparison==='BETWEEN')return `${chartNumber(target.min,indicatorCode,fieldKey)}–${chartNumber(target.max,indicatorCode,fieldKey)}`;
 const sign={GTE:'≥',LTE:'≤',EQ:'='}[target.comparison]||'';
 return `${sign} ${chartNumber(target.min,indicatorCode,fieldKey)}`;
}
function makeAnnualMultiSvg(series, labels, type, kind, multi, showTargets=true){
 const rows=series.map((s,i)=>({name:s.itemLabel,indicatorCode:s.indicatorCode,fieldKey:s.fieldKey,color:multi?annualSeriesColor(i,s.itemLabel):isEmergencyChartItem(s.itemLabel)?ANNUAL_EMERGENCY_COLOR:kind==='month'?'#14a99d':'#3986c6',values:(kind==='month'?s.months:s.quarters).map(parseAnnualNumeric),target:showTargets?normalizeChartTarget(s.target):null}));
 const valid=rows.flatMap(r=>r.values.filter(v=>v!==null));
 const targetValues=rows.flatMap(r=>r.target?[r.target.min,...(r.target.comparison==='BETWEEN'?[r.target.max]:[])]:[]);
 const scaleValues=[...valid,...targetValues];
 if(!scaleValues.length){const directQuarter=kind==='quarter'&&series[0]?.periodType==='QUARTER';return `<p class="annual-plot-empty">${kind==='month'?'Chưa có tháng nào được nhập số liệu.':directQuarter?'Chưa có quý nào được nhập.':'Chưa có quý nào đủ số liệu 3 tháng.'}</p>`;}
 const n=rows.length, count=labels.length;
 const W=multi?(type==='bar'?Math.max(850,112+count*(n*49+38)):Math.max(870,112+count*110)):760;
 const H=multi?390:318, left=78,right=rows.some(r=>r.target)?86:26,top=57,bottom=47;
 const plotW=W-left-right,plotH=H-top-bottom;
 const low=Math.min(...scaleValues),high=Math.max(...scaleValues);
 let minY,maxY;
 const delta=high-low||Math.max(Math.abs(high)*.12,1);
 if(type==='bar'){
  minY=Math.min(low,0);maxY=Math.max(high,0);
  if(minY===maxY)maxY=minY+1;
  const pad=(maxY-minY)*.18;
  maxY+=pad;
  if(minY<0)minY-=pad*.35;
 }else{
  minY=low-delta*.18;maxY=high+delta*.28;
  if(low>=0)minY=Math.max(0,minY);
 }
 if(!(maxY>minY))maxY=minY+1;
 const y=v=>top+(maxY-v)/(maxY-minY)*plotH;
 const zeroY=y(Math.max(minY,Math.min(maxY,0)));
 const slot=plotW/count;
 const x=i=>left+slot*(i+.5);
 const labelColor='#334b60';
 const indicatorCode=rows[0]?.indicatorCode;
 const fieldKey=rows[0]?.fieldKey;
 const formatted=v=>chartNumber(v,indicatorCode,fieldKey);
 const labelText=(cx,cy,str,color,opts={})=>{
  const anchor=opts.anchor||'middle',clampX=Math.max(left+6,Math.min(W-right-6,cx));
  const textWidth=Math.max(23,String(str).length*6.7+9);
  return `<rect x="${(clampX-textWidth/2).toFixed(1)}" y="${(cy-12.5).toFixed(1)}" width="${textWidth.toFixed(1)}" height="16" rx="3" fill="#fff" fill-opacity=".87" pointer-events="none"/><text x="${clampX.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="${anchor}" class="annual-data-label" fill="${color}">${safe(str)}</text>`;
 };
 const dims=`viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"`;
 let svg=`<svg class="annual-svg${multi?' annual-svg-wide':''}" ${dims} xmlns="http://www.w3.org/2000/svg" aria-hidden="true"${multi?` style="min-width:${W}px"`:''}>`;
 // Grid, trục Y, trục X
 for(let j=0;j<=4;j++){
  const yy=top+j*plotH/4;
  const val=maxY-(maxY-minY)*j/4;
  svg+=`<line x1="${left}" y1="${yy.toFixed(2)}" x2="${W-right}" y2="${yy.toFixed(2)}" stroke="#e8eef4" stroke-width="1"/><text x="${left-11}" y="${(yy+4).toFixed(2)}" text-anchor="end" class="annual-axis-text">${safe(formatted(val))}</text>`;
 }
 svg+=`<line x1="${left}" y1="${top}" x2="${left}" y2="${H-bottom}" stroke="#cbd9e5" stroke-width="1"/>`;
 for(let i=0;i<count;i++){
  const has=rows.some(r=>r.values[i]!==null);
  svg+=`<text x="${x(i).toFixed(2)}" y="${H-bottom+25}" text-anchor="middle" class="annual-x-label${has?'':' is-missing'}">${labels[i]}</text>`;
 }
 // Vùng mục tiêu được vẽ một lần cho mỗi ngưỡng; tránh tô đậm lặp khi chỉ số 7/8 áp dụng chung.
 const drawnTargetBands=new Set();
 for(const row of rows){
  if(!row.target||row.target.comparison!=='BETWEEN')continue;
  const target=row.target;
  const key=`${target.comparison}:${target.min}:${target.max}`;
  if(drawnTargetBands.has(key))continue;
  drawnTargetBands.add(key);
  const title=`${row.name} – ${chartTargetDescription(target,row.indicatorCode,row.fieldKey)}`;
  const targetColor=ANNUAL_TARGET_COLOR;
  const upperY=y(target.max),lowerY=y(target.min);
  svg+=`<rect x="${left}" y="${upperY.toFixed(2)}" width="${plotW}" height="${Math.max(1,lowerY-upperY).toFixed(2)}" fill="${targetColor}" fill-opacity=".08"><title>${safe(title)}</title></rect>`;
 }
 if(type==='bar'){
  // Tách riêng tất cả các khoa tại từng tháng/quý, không cộng dồn / không che cột.
  const gap=multi?8:0,barWidth=multi?Math.min(37,(slot-20)/n-gap):Math.min(44,slot*.56);
  const stride=barWidth+gap;
  for(let i=0;i<count;i++){
   for(let j=0;j<n;j++){
    const row=rows[j],v=row.values[i];if(v===null)continue;
    const cx=x(i)+(j-(n-1)/2)*stride;
    const vy=y(v),hy=Math.max(1,Math.abs(zeroY-vy));
    const barTop=Math.min(vy,zeroY);
    svg+=`<rect class="annual-data-bar" x="${(cx-barWidth/2).toFixed(2)}" y="${barTop.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${hy.toFixed(2)}" rx="3" fill="${row.color}" opacity=".94"><title>${safe(row.name)} – ${labels[i]}: ${safe(formatted(v))}</title></rect>`;
    // Ghi nhãn ngay trên đầu cột; mỗi khoa một màu.
    svg+=labelText(cx,Math.max(16,v>=0?barTop-7:zeroY-7),formatted(v),labelColor);
   }
  }
 }else{
  // Mỗi khoa có một đường riêng. Kỳ thiếu giữ khoảng trống, không vẽ 0.
  for(let j=0;j<n;j++){
   const r=rows[j];
   for(let i=1;i<count;i++){
    if(r.values[i-1]===null||r.values[i]===null)continue;
    svg+=`<line x1="${x(i-1).toFixed(2)}" y1="${y(r.values[i-1]).toFixed(2)}" x2="${x(i).toFixed(2)}" y2="${y(r.values[i]).toFixed(2)}" stroke="${r.color}" stroke-width="${multi?2.5:3}" stroke-linecap="round" opacity=".92"/>`;
   }
  }
  // Tránh chồng nhãn ở cùng kỳ bằng cách điều chỉnh độ cao (giữ đúng điểm đánh dấu).
  for(let i=0;i<count;i++){
   const pt=rows.map((r,j)=>({r,j,v:r.values[i]})).filter(p=>p.v!==null)
       .map(p=>({...p,py:y(p.v)})).sort((a,b)=>a.py-b.py);
   const minSpace=multi?17:16;
   let previous=-Infinity;
   for(const p of pt){
    p.ly=Math.max(19,p.py-10,previous+minSpace);
    previous=p.ly;
   }
   // Dồn nhãn nếu nhóm nhãn cuối vượt khỏi vùng biểu đồ.
   if(pt.length&&pt[pt.length-1].ly>H-bottom-7){
    const shift=pt[pt.length-1].ly-(H-bottom-7);
    pt.forEach(p=>p.ly=Math.max(15,p.ly-shift));
   }
   for(const p of pt){
    const xx=x(i),dy=Math.abs((p.ly+4)-p.py);
    if(dy>16)svg+=`<line x1="${xx}" y1="${p.py}" x2="${xx}" y2="${p.ly+4}" stroke="${p.r.color}" stroke-width=".8" opacity=".3"/>`;
    svg+=`<circle cx="${xx}" cy="${p.py.toFixed(2)}" r="${multi?4.5:5}" fill="${p.r.color}" stroke="#fff" stroke-width="1.5"><title>${safe(p.r.name)} – ${labels[i]}: ${safe(formatted(p.v))}</title></circle>`;
    svg+=labelText(xx,p.ly,formatted(p.v),p.r.color);
   }
  }
 }
 // Đường mục tiêu nét đứt chạy hết vùng biểu đồ; nhãn giá trị được đặt ở cuối đường.
 // Các ngưỡng giống nhau chỉ vẽ một lần, nhất là mục tiêu chung của chỉ số 7 và 8.
 const drawnTargetLines=new Set();
 for(const row of rows){
  if(!row.target)continue;
  const target=row.target;
  const targetKey=`${target.comparison}:${target.min}:${target.max??''}`;
  if(drawnTargetLines.has(targetKey))continue;
  drawnTargetLines.add(targetKey);
  const shared=isSharedDepartmentTargetIndicator(row.indicatorCode);
  const targetColor=ANNUAL_TARGET_COLOR;
  const title=`${shared?'Mục tiêu chung':row.name} – ${chartTargetDescription(target,row.indicatorCode,row.fieldKey)}`;
  const values=target.comparison==='BETWEEN'?[target.min,target.max]:[target.min];
  for(const value of values){
   const yy=y(value);
   const label=target.comparison==='BETWEEN'
    ?chartNumber(value,row.indicatorCode,row.fieldKey)
    :chartTargetEndLabel(target,row.indicatorCode,row.fieldKey);
   const labelWidth=Math.max(38,label.length*6.6+12);
   const labelRight=W-5;
   const labelLeft=Math.max(left+4,labelRight-labelWidth);
   const labelTop=Math.max(3,Math.min(H-19,yy-10));
   const lineEnd=Math.max(left+8,labelLeft-3).toFixed(2);
   // Chỉ vẽ một nét đứt đỏ mảnh; không thêm viền dày để tránh lấn át dữ liệu.
   svg+=`<line x1="${left}" y1="${yy.toFixed(2)}" x2="${lineEnd}" y2="${yy.toFixed(2)}" stroke="${targetColor}" stroke-width="1.5" stroke-dasharray="5 4" stroke-linecap="butt" opacity=".95"><title>${safe(title)}</title></line>`;
   svg+=`<rect x="${labelLeft.toFixed(2)}" y="${labelTop.toFixed(2)}" width="${(labelRight-labelLeft).toFixed(2)}" height="18" rx="2" fill="#fff" fill-opacity=".94" pointer-events="none"/>`;
   svg+=`<text x="${(labelRight-5).toFixed(2)}" y="${(labelTop+12.5).toFixed(2)}" text-anchor="end" font-family="Inter,Arial,sans-serif" font-size="10.5" font-weight="700" fill="${ANNUAL_TARGET_TEXT_COLOR}" pointer-events="none">${safe(label)}</text>`;
  }
 }
 svg+='</svg>';
 return svg;
}
function openTargetModal(){
 if(!state.annualSource||state.annualSource.year!==currentYear()||state.annualSource.departmentCode!==$('annualDepartment').value){
  toast('Vui lòng chờ bảng tổng hợp tải xong rồi cấu hình mục tiêu.',true);return;
 }
 const items=state.annualTargetItems||[];
 if(!items.length){toast('Đơn vị này chưa có chỉ số với trường dữ liệu số để cấu hình mục tiêu.',true);return;}
 const dept=departments().find(d=>d.code===$('annualDepartment').value);
 $('targetModalTitle').textContent=`Cấu hình mục tiêu ${currentYear()}`;
 $('targetModalMeta').textContent=`${dept?.name||$('annualDepartment').value} · ${items.length} chỉ số. Mỗi chỉ số chỉ có một mục tiêu trong năm đang chọn.`;
 $('targetRows').innerHTML=items.map(item=>{
  const t=state.annualTargets.get(String(item.indicatorId))||{};
  const comparison=t.comparison||'UNSET';
  const selectedItem=String(t.item_id??item.defaultItemId??'');
  const selectedField=String(t.field_id??item.defaultFieldId??'');
  const itemOptions=item.items.map(x=>`<option value="${safe(x.id)}" ${selectedItem===String(x.id)?'selected':''}>${safe(x.label)}</option>`).join('');
  const fieldOptions=item.fields.map(x=>`<option value="${safe(x.id)}" ${selectedField===String(x.id)?'selected':''}>${safe(x.label)}</option>`).join('');
  const fixedItem=item.hasHospitalItem||item.items.length===1;
  const itemHint=item.appliesToAllItems
   ?'Một mục tiêu chung được áp dụng và đánh giá cho tất cả khoa/phòng trong chỉ số.'
   :item.hasHospitalItem?'Ưu tiên đánh giá theo Toàn viện; các khoa khác chỉ tham khảo.':item.items.length===1?'Chỉ số chỉ có một hạng mục dữ liệu.':'Không có dòng Toàn viện; chọn một hạng mục đại diện để đánh giá.';
  const fieldHint=item.fields.length>1?'Chỉ số có nhiều trường số; chọn trường dùng để đối chiếu mục tiêu.':'Trường số liệu dùng để đối chiếu mục tiêu.';
  const itemCell=item.appliesToAllItems
   ?'<span class="target-scope-badge">Tất cả khoa/phòng</span>'
   :`<select class="control" data-target-item ${fixedItem?'disabled':''}>${item.items.length>1&&!fixedItem?'<option value="">— Chọn hạng mục —</option>':''}${itemOptions}</select>`;
  return `<tr data-target-row data-indicator-id="${safe(item.indicatorId)}" data-apply-all-items="${item.appliesToAllItems?'true':'false'}">
   <td><strong>Chỉ số ${safe(item.indicatorCode)} — ${safe(item.indicatorTitle)}</strong><small>${item.periodType==='YEAR'?'Chu kỳ theo năm':item.periodType==='QUARTER'?'Chu kỳ theo quý':'Chu kỳ theo tháng'}</small><small class="target-fields">${safe(itemHint)}</small></td>
   <td>${itemCell}</td>
   <td><select class="control" data-target-field ${item.fields.length===1?'disabled':''}>${fieldOptions}</select><small class="target-cell-hint">${safe(fieldHint)}</small></td>
   <td><select class="control target-comparison" data-target-comparison>
    <option value="UNSET" ${comparison==='UNSET'?'selected':''}>Chưa đặt</option>
    <option value="GTE" ${comparison==='GTE'?'selected':''}>≥ Tối thiểu</option>
    <option value="LTE" ${comparison==='LTE'?'selected':''}>≤ Tối đa</option>
    <option value="EQ" ${comparison==='EQ'?'selected':''}>= Bằng</option>
    <option value="BETWEEN" ${comparison==='BETWEEN'?'selected':''}>Trong khoảng</option>
   </select></td>
   <td><input class="control" data-target-min type="number" step="any" value="${t.target_min===null||t.target_min===undefined?'':safe(t.target_min)}" placeholder="${comparison==='LTE'?'Ngưỡng tối đa':comparison==='EQ'?'Giá trị mục tiêu':comparison==='BETWEEN'?'Từ':'Mức mục tiêu'}"></td>
   <td><input class="control" data-target-max type="number" step="any" value="${t.target_max===null||t.target_max===undefined?'':safe(t.target_max)}" placeholder="Đến" ${comparison==='BETWEEN'?'':'disabled'}></td>
   <td><input class="control" data-target-note type="text" maxlength="500" value="${safe(t.note||'')}" placeholder="Ghi chú (nếu có)"></td>
  </tr>`;
 }).join('');
 $('targetModal').hidden=false;
}
function updateTargetRow(row){
 const comparison=row.querySelector('[data-target-comparison]').value;
 const min=row.querySelector('[data-target-min]');
 const max=row.querySelector('[data-target-max]');
 min.placeholder=comparison==='LTE'?'Ngưỡng tối đa':comparison==='EQ'?'Giá trị mục tiêu':comparison==='BETWEEN'?'Từ':'Mức mục tiêu';
 max.disabled=comparison!=='BETWEEN';
 if(comparison==='UNSET'){min.value='';max.value='';}
}
async function saveAnnualTargets(){
 const button=$('saveAnnualTargets');
 const rows=[...$('targetRows').querySelectorAll('[data-target-row]')];
 const targets=rows.map(row=>({
  indicator_id:Number(row.dataset.indicatorId),
  item_id:row.dataset.applyAllItems==='true'?null:(row.querySelector('[data-target-item]')?.value||null),
  field_id:row.querySelector('[data-target-field]').value||null,
  comparison:row.querySelector('[data-target-comparison]').value,
  target_min:row.querySelector('[data-target-min]').value,
  target_max:row.querySelector('[data-target-max]').value,
  note:row.querySelector('[data-target-note]').value
 }));
 button.disabled=true;
 try{
  const result=await postAction('targets',{year:currentYear(),department_code:$('annualDepartment').value,targets});
  $('targetModal').hidden=true;
  toast(result.message||'Đã lưu mục tiêu');
  await loadAnnual();
 }catch(ex){showError(ex);}finally{button.disabled=false;}
}
function exportXlsx(){
 try{
  const code=$('annualDepartment').value;
  if(!state.annualSource || state.annualSource.year!==currentYear() || state.annualSource.departmentCode!==code){
   toast('Vui lòng chờ bảng tổng hợp tải xong rồi xuất Excel.',true);
   return;
  }
  const dept=departments().find(d=>d.code===code);
  downloadAnnualXlsx({
   year:currentYear(),
   departmentCode:code,
   departmentName:dept?.name||code,
   rows:state.annualRows,
   includeMonths:state.annualHasMonthly!==false
  });
 }catch(e){toast(e.message||'Không thể xuất Excel.',true);}
}


function clearAnnualAIResult(message='Nhận xét AI chưa được tạo cho bảng của đơn vị đang chọn.'){
 state.annualAIResult=null;state.annualRowAIComments=[];
 if($('annualAiStatus'))$('annualAiStatus').textContent=message;
 document.querySelectorAll('[data-ai-row]').forEach(node=>{node.hidden=true;node.textContent='';});
}
function renderAnnualAIRowComments(){
 const byIndex=new Map((state.annualRowAIComments||[]).map(row=>[Number(row.rowIndex),row]));
 document.querySelectorAll('[data-ai-row]').forEach(node=>{
  const row=byIndex.get(Number(node.dataset.aiRow));
  const content=row?String(row.comment||'').trim():'';
  node.textContent=content?`AI: ${content}`:'';
  node.hidden=!content;
 });
}
function annualAIRequestPayload(){
 const code=$('annualDepartment').value;
 const dept=departments().find(d=>d.code===code);
 if(!code)throw Error('Vui lòng chọn đơn vị phụ trách.');
 if(!state.annualSource||state.annualSource.year!==currentYear()||state.annualSource.departmentCode!==code)
  throw Error('Vui lòng chờ bảng tổng hợp tải xong.');
 // annualRows được tạo từ danh mục chỉ số thuộc đúng đơn vị đang chọn;
 // các dòng Toàn viện/khoa/phòng bên trong là các hạng mục của chính bảng đó.
 return {year:currentYear(),departmentCode:code,departmentName:dept?.name||code,
  includeMonths:state.annualHasMonthly!==false,reportMode:'annual',selectedQuarters:[],
  rows:state.annualRows};
}
function mergeAnnualAIResults(results,payload){
 const analyses=results.map(item=>item.analysis||{});
 const uniqueTexts=(key,max=8)=>{
  const seen=new Set(),out=[];
  for(const value of analyses.flatMap(item=>Array.isArray(item[key])?item[key]:[])){
   const textValue=String(value||'').trim();
   const normalized=textValue.toLocaleLowerCase('vi');
   if(textValue&&!seen.has(normalized)){seen.add(normalized);out.push(textValue);}
   if(out.length>=max)break;
  }
  return out;
 };
 const analyzedRows=results.reduce((sum,item)=>sum+Number(item.analyzedRows||0),0);
 const totalRows=payload.rows.length;
 const strengths=uniqueTexts('strengths'),limitations=uniqueTexts('limitations');
 const crossQuarterAnalysis=uniqueTexts('crossQuarterAnalysis');
 const responsibilities=uniqueTexts('responsibilities');
 const batchOverviews=[...new Set(analyses.map(item=>String(item.overview||'').trim()).filter(Boolean))].slice(0,2);
 const overview=`Đã phân tích ${analyzedRows}/${totalRows} dòng chỉ số có dữ liệu thuộc ${payload.departmentName}. ${batchOverviews.join(' ')}`.trim();
 const conclusions=[...new Set(analyses.map(item=>String(item.conclusion||'').trim()).filter(Boolean))].slice(0,2);
 const conclusion=conclusions.join(' ')||'Tiếp tục theo dõi các chỉ số, rà soát dữ liệu và thực hiện giải pháp cải tiến theo kết quả đánh giá.';
 const analysis={overview,strengths,limitations,crossQuarterAnalysis,responsibilities,conclusion};
 const rowComments=results.flatMap(item=>Array.isArray(item.rowComments)?item.rowComments:[])
  .sort((a,b)=>Number(a.rowIndex)-Number(b.rowIndex));
 return {analysis,rowComments,analyzedRows,totalRows,department:payload.departmentName,year:payload.year,
  model:results.find(item=>item.model)?.model||''};
}
const annualDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function paceGroqAfterSuccess(rateLimit){
 // Nhịp tối thiểu giúp tránh dồn request; nếu TPM còn ít thì đợi theo reset header của Groq.
 let waitMs=2200;
 const remaining=Number(rateLimit?.remainingTokens),limit=Number(rateLimit?.limitTokens),reset=Number(rateLimit?.resetTokensSeconds);
 if(Number.isFinite(remaining)&&Number.isFinite(limit)&&limit>0&&Number.isFinite(reset)&&reset>0){
  const safetyThreshold=Math.min(1800,Math.max(500,Math.round(limit*0.2)));
  if(remaining<safetyThreshold)waitMs=Math.max(waitMs,Math.ceil((reset+1)*1000));
 }
 if(waitMs>2200){
  $('annualAiStatus').textContent=`Đang chờ Groq cấp lại hạn mức token (${Math.ceil(waitMs/1000)} giây) để tiếp tục phân tích...`;
 }
 await annualDelay(Math.min(waitMs,120000));
}
async function requestAnnualAIBatch(batchPayload,attempt=0){
 try{
  const result=await api('annual',{method:'POST',body:JSON.stringify({...batchPayload,action:'ai-assessment'})});
  await paceGroqAfterSuccess(result.rateLimit);
  return [result];
 }catch(error){
  const message=String(error?.message||'');
  // Nếu một lô vẫn vượt giới hạn token, tự tách đôi đến khi yêu cầu đủ nhỏ.
  if((error?.status===413||/vượt giới hạn token|kích thước yêu cầu/i.test(message))&&batchPayload.rows.length>1){
   const middle=Math.ceil(batchPayload.rows.length/2);
   const first=await requestAnnualAIBatch({...batchPayload,rows:batchPayload.rows.slice(0,middle)});
   const second=await requestAnnualAIBatch({...batchPayload,rows:batchPayload.rows.slice(middle),rowOffset:Number(batchPayload.rowOffset||0)+middle});
   return [...first,...second];
  }
  // Không retry nếu Groq đã hết hạn mức ngày; chờ vài giây không thể khôi phục quota ngày.
  if(error?.status===429&&/hết hạn mức .*ngày|hạn mức ngày/i.test(message))throw error;
  const waitMatch=message.match(/(?:chờ|sau)\s+(\d+(?:[.,]\d+)?)\s+giây/i);
  if(error?.status===429&&attempt<4){
   const suggested=waitMatch?Number(waitMatch[1].replace(',','.')):Math.min(60,10*Math.pow(2,attempt));
   const waitMs=Math.min(120000,Math.max(3000,Math.ceil(suggested+1)*1000));
   $('annualAiStatus').textContent=`Groq đang giới hạn tốc độ; hệ thống sẽ tự chờ ${Math.ceil(waitMs/1000)} giây rồi tiếp tục...`;
   await annualDelay(waitMs);
   return requestAnnualAIBatch(batchPayload,attempt+1);
  }
  throw error;
 }
}
async function generateAnnualAI(){
 const button=$('annualAiAnalyze');
 if(state.annualAIbusy)return null;
 let payload;
 try{payload=annualAIRequestPayload();}catch(e){toast(e.message,true);return null;}
 if(!payload.rows.length){toast('Bảng của đơn vị đang chọn không có chỉ số để phân tích.',true);return null;}
 state.annualAIbusy=true;button.disabled=true;
 const batchSize=4,totalBatches=Math.ceil(payload.rows.length/batchSize),batchResults=[];
 try{
  for(let start=0;start<payload.rows.length;start+=batchSize){
   const end=Math.min(start+batchSize,payload.rows.length);
   $('annualAiStatus').textContent=`Đang đánh giá ${payload.departmentName}: nhóm ${Math.floor(start/batchSize)+1}/${totalBatches} · Dòng ${start+1}–${end}/${payload.rows.length}. Chỉ xử lý bảng chỉ số của đơn vị đang chọn...`;
   const batchPayload={...payload,rows:payload.rows.slice(start,end),rowOffset:start};
   const results=await requestAnnualAIBatch(batchPayload);
   batchResults.push(...results);
  }
  const stillSameScope=payload.year===currentYear()&&payload.departmentCode===$('annualDepartment').value;
  if(!stillSameScope)return null;
  const merged=mergeAnnualAIResults(batchResults,payload);
  state.annualAIResult=merged.analysis;
  state.annualRowAIComments=merged.rowComments;
  renderAnnualAIRowComments();
  $('annualAiStatus').textContent=`Hoàn thành đánh giá ${merged.analyzedRows}/${merged.totalRows} dòng có dữ liệu · Đơn vị: ${merged.department} · Năm ${merged.year}${merged.model?` · Model ${merged.model}`:''}. AI chỉ đánh giá các chỉ số thuộc bảng tổng hợp của đơn vị này; các khoa/phòng khác không được tải hoặc phân tích riêng.`;
  toast(`AI đã đánh giá xong bảng ${merged.department}.`);
  return merged;
 }catch(e){$('annualAiStatus').textContent='Không hoàn thành được đánh giá AI cho đơn vị đang chọn.';toast(e.message||'Không gọi được AI.',true);return null;}
 finally{state.annualAIbusy=false;button.disabled=false;}
}

async function loadUsers(){
 const r=await api('users');
 $('recoveryPendingCounter').hidden=!r.users.some(u=>u.recovery_pending);
 $('recoveryPendingCounter').textContent=r.users.filter(u=>u.recovery_pending).length+' yêu cầu quên MK';
 state.adminUsers=r.users;
 $('usersBody').innerHTML=r.users.map(u=>`<tr><td><strong>${safe(u.full_name)}</strong>${u.employee_code?`<div class="muted-small">NV: ${safe(u.employee_code)}</div>`:''}</td><td>${safe(u.username)}${u.recovery_pending?'<div class="recovery-badge">● Yêu cầu quên mật khẩu</div>':''}${u.phone_masked?`<div class="muted-small">SĐT: ${safe(u.phone_masked)}</div>`:''}${u.has_cccd?'<div class="muted-small">CCCD: Đã lưu</div>':''}</td><td>${safe(roleLabel[u.role]||u.role)}</td><td>${safe(u.department_name||'Toàn hệ thống')}</td><td>${statusFlag(u.is_active&&u.department_active!==false&&u.employee_active!==false)}${u.is_active&&!u.department_active?'<div class="muted-small">Khoa/phòng đã khóa</div>':''}${u.must_change_password?'<div class="muted-small">Cần đổi mật khẩu</div>':''}</td><td><div class="table-actions"><button class="mini-btn" type="button" data-user-contact="${u.id}">Sửa liên hệ</button>${u.role==='admin'?'':`<button class="mini-btn" type="button" data-user-reset="${u.id}">Cấp lại mật khẩu</button><button class="mini-btn ${u.is_active?'danger-btn':''}" type="button" data-user-status="${u.id}" data-enable="${u.is_active?'false':'true'}">${u.is_active?'Khóa':'Kích hoạt'}</button>`}</div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Chưa có tài khoản</td></tr>';
}
function statusFlag(active){return `<span class="tag ${active?'tag-green':'tag-red'}">${active?'Hoạt động':'Đã khóa'}</span>`;}
function showIssuedCredentials(result){
 if(!result.temporary_password)return;
 $('issuedUsername').value=result.username||'';
 $('issuedPassword').value=result.temporary_password;
 $('credentialModal').hidden=false;
}
function resetDepartmentForm(){
 $('departmentForm').reset();$('editDepartmentId').value='';$('departmentCode').disabled=false;
 $('departmentFormTitle').textContent='Thêm khoa/phòng';$('cancelDepartmentEdit').hidden=true;
}
function resetEmployeeForm(){
 $('employeeForm').reset();$('editEmployeeId').value='';$('employeeCode').disabled=false;
 $('employeeFormTitle').textContent='Thêm nhân viên';$('cancelEmployeeEdit').hidden=true;
}
async function refreshCatalogDepartments(){
 const r=await api('catalog?'+qs({year:currentYear()}));state.catalog=r;
 for(const id of ['entryDepartment','historyDepartment','annualDepartment','newDepartment'])setSelectOptions(id);
 setEmployeeDepartmentOptions();
}
async function loadDepartments(){
 const r=await api('departments');
 $('departmentBody').innerHTML=r.departments.map(d=>`<tr><td><strong>${safe(d.code)}</strong><div>${safe(d.name)}</div></td><td>${d.employee_count}</td><td>${d.account_count}</td><td>${d.indicator_count}</td><td>${d.report_count}</td><td>${statusFlag(d.is_active)}</td><td><div class="table-actions"><button class="mini-btn" type="button" data-dept-edit="${d.id}">Sửa</button><button class="mini-btn ${d.is_active?'danger-btn':''}" type="button" data-dept-status="${d.id}" data-enable="${d.is_active?'false':'true'}">${d.is_active?'Ngừng sử dụng':'Kích hoạt'}</button></div></td></tr>`).join('');
 state.adminDepartments=r.departments;
}
async function loadEmployees(){
 const r=await api('employees');
 state.adminEmployees=r.employees;
 setEmployeeDepartmentOptions();
 $('employeeBody').innerHTML=r.employees.map(e=>`<tr><td><strong>${safe(e.employee_code)}</strong></td><td>${safe(e.full_name)}<div class="muted-small">${safe(e.job_title||'')}</div>${e.phone_number?`<div class="muted-small">SĐT: ${safe(e.phone_number)}</div>`:''}${e.has_cccd?'<div class="muted-small">CCCD: Đã lưu</div>':''}</td><td>${safe(e.department_name)}</td><td>${safe(e.username)}${e.account_active?'':' <span class="muted-small">(tài khoản khóa)</span>'}</td><td>${statusFlag(e.is_active)}</td><td><div class="table-actions"><button class="mini-btn" type="button" data-emp-edit="${e.id}">Sửa</button><button class="mini-btn ${e.is_active?'danger-btn':''}" type="button" data-emp-status="${e.id}" data-enable="${e.is_active?'false':'true'}">${e.is_active?'Ngừng':'Kích hoạt'}</button></div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Chưa có nhân viên</td></tr>';
}
async function postAction(endpoint,payload){return api(endpoint,{method:'POST',body:JSON.stringify(payload)});}
function showError(ex){toast(ex.message||'Thao tác không thành công',true);}

function bindEvents(){
 $('forgotOpen').addEventListener('click',showForgot);
 $('forgotBack').addEventListener('click',showLogin);
 $('forgotRetry').addEventListener('click',resetForgotVerify);
 $('forgotForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
   $('forgotFeedback').hidden=true;
   try{
     const response=await postAction('forgot',{action:'verify',username:$('forgotUsername').value,method:$('forgotMethod').value,last4:$('forgotLast4').value});
     if(!response.verified||!response.reset_token)throw Error('Xác minh không thành công.');
     recoveryResetToken=response.reset_token;
     $('forgotVerifiedAccount').textContent=$('forgotUsername').value.trim();
     $('forgotLast4').value='';$('forgotForm').hidden=true;$('forgotResetForm').hidden=false;
     $('forgotNewPassword').focus();
   }catch(error){$('forgotLast4').value='';$('forgotFeedback').textContent=error.message||'Không thể xác minh. Vui lòng thử lại.';$('forgotFeedback').hidden=false;}
   finally{btn.disabled=false;}
 });
 $('forgotResetForm').addEventListener('submit',async e=>{e.preventDefault();
   const pass=$('forgotNewPassword').value;
   if(pass!==$('forgotConfirmPassword').value){$('forgotFeedback').textContent='Hai lần nhập mật khẩu mới không trùng nhau.';$('forgotFeedback').hidden=false;return;}
   const btn=e.target.querySelector('[type=submit]');btn.disabled=true;$('forgotFeedback').hidden=true;
   try{
     const response=await postAction('forgot',{action:'reset',reset_token:recoveryResetToken,new_password:pass});
     const username=$('forgotUsername').value.trim();
     resetForgotVerify();showLogin();$('loginUsername').value=username;$('loginPassword').value='';
     toast(response.message||'Đổi mật khẩu thành công. Vui lòng đăng nhập.');
   }catch(error){
     $('forgotNewPassword').value='';$('forgotConfirmPassword').value='';
     $('forgotFeedback').textContent=error.message||'Không thể đổi mật khẩu. Vui lòng xác minh lại.';$('forgotFeedback').hidden=false;
   }finally{btn.disabled=false;}
 });
 $('loginForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const d=await api('auth',{method:'POST',body:JSON.stringify({action:'login',username:$('loginUsername').value,password:$('loginPassword').value})});state.user=d.user;$('loginPassword').value='';if(state.user.must_change_password)showChangePassword();else await loadApp();toast('Đăng nhập thành công');}catch(err){toast(err.message,true);}finally{b.disabled=false;}});
 $('logoutBtn').addEventListener('click',async()=>{try{await api('auth',{method:'POST',body:JSON.stringify({action:'logout'})});}catch{}state.user=null;showLogin();});
 document.querySelectorAll('.nav-link').forEach(x=>x.addEventListener('click',()=>navigate(x.dataset.view)));
 let previousYear=$('year').value;
 $('year').addEventListener('change',async()=>{
  if(refreshEntryExcel.hasStaged?.()){
   if(!confirm('Có dữ liệu Excel nhiều tháng chưa lưu. Chuyển năm sẽ hủy phần dữ liệu đang chờ. Bạn có muốn tiếp tục?')){$('year').value=previousYear;return;}
   refreshEntryExcel.discardStaged?.();
  }
  previousYear=$('year').value;
  $('targetModal').hidden=true;
  try{
   const fresh=await api('catalog?'+qs({year:currentYear()}));
   state.catalog=fresh;
   for(const id of ['entryDepartment','historyDepartment','annualDepartment','newDepartment'])setSelectOptions(id);
   setEmployeeDepartmentOptions();
   if($('yearPill'))$('yearPill').textContent=`● NĂM ${currentYear()}`;
   await navigate(state.view);
  }catch(ex){toast(ex.message,true);}
 });$('month').addEventListener('change',()=>{if(state.view==='dashboard'||state.view==='entry')navigate(state.view)});
 $('entryDepartment').addEventListener('change',()=>{
  if(refreshEntryExcel.hasStaged?.()){
   if(!confirm('Có dữ liệu Excel nhiều tháng chưa lưu. Đổi khoa/phòng sẽ hủy phần dữ liệu đang chờ. Tiếp tục?')){$('entryDepartment').value=previousEntryDepartment;return;}
   refreshEntryExcel.discardStaged?.();
  }
  previousEntryDepartment=$('entryDepartment').value;syncEntryCycleOptions();loadEntry();
 });
 $('entryCycle').addEventListener('change',()=>{
  if(refreshEntryExcel.hasStaged?.()&&$('entryCycle').value!=='MONTH'){
   if(!confirm('Có dữ liệu Excel nhiều tháng chưa lưu. Chuyển sang chu kỳ quý/năm sẽ hủy phần dữ liệu đang chờ. Tiếp tục?')){syncEntryCycleOptions('MONTH');return;}
   refreshEntryExcel.discardStaged?.();
  }
  setPeriodNumberOptions($('entryCycle').value,'entry');
  loadEntry();
 });$('reloadEntry').addEventListener('click',loadEntry);
 $('historyDepartment').addEventListener('change',loadHistory);$('annualDepartment').addEventListener('change',()=>{$('targetModal').hidden=true;loadAnnual();});
 $('targetSettings').addEventListener('click',openTargetModal);
 $('targetModalClose').addEventListener('click',()=>{$('targetModal').hidden=true;});
 $('targetModalCancel').addEventListener('click',()=>{$('targetModal').hidden=true;});
 $('saveAnnualTargets').addEventListener('click',saveAnnualTargets);
 $('targetRows').addEventListener('change',e=>{const row=e.target.closest('[data-target-row]');if(row&&e.target.matches('[data-target-comparison]'))updateTargetRow(row);});
 for(const id of ['annualChartIndicator','annualChartItem','annualChartField'])$(id).addEventListener('change',syncAnnualChartFilters);
 for(const id of ['annualMonthChartType','annualQuarterChartType'])$(id).addEventListener('change',renderAnnualCharts);
 $('annualShowTargets').addEventListener('change',renderAnnualCharts);
 $('entryContent').addEventListener('input',e=>{
  const field=e.target.closest('input[data-field]:not([data-calculated])');
  if(field)field.dataset.dirty='true';
  refreshCalculatedRatios();updateEntryCounter();
 });
 $('entryContent').addEventListener('change',e=>{
  const field=e.target.closest('input[data-field]:not([data-calculated])');
  if(field)normalizeEntryInput(field);
 });
 $('saveBtn').addEventListener('click',()=>saveReport('save'));
 $('submitBtn').addEventListener('click',()=>saveReport('submit'));
 $('reopenBtn').addEventListener('click',reopen);
 $('exportCsv').addEventListener('click',exportXlsx);
 $('annualAiAnalyze').addEventListener('click',()=>generateAnnualAI());
 // Đã bỏ giao diện chọn quý xuất Word; không cần cập nhật tùy chọn quý tại đây.
 $('progressBody').addEventListener('click',e=>{const btn=e.target.closest('[data-go-dept]');if(btn){$('entryDepartment').value=btn.dataset.goDept;syncEntryCycleOptions('MONTH');navigate('entry')}});
 $('historyBody').addEventListener('click',e=>{const btn=e.target.closest('[data-go-period]');if(btn){$('entryDepartment').value=$('historyDepartment').value;syncEntryCycleOptions(btn.dataset.goPeriod);if(btn.dataset.goPeriod!=='YEAR')$('month').value=btn.dataset.goMonth;navigate('entry')}});
 $('menuToggle').addEventListener('click',()=>{if(window.innerWidth<=760){document.body.classList.toggle('mobile-open')}else{document.body.classList.toggle('is-collapsed')}});
 $('sideCollapse').addEventListener('click',()=>{if(window.innerWidth<=760){document.body.classList.remove('mobile-open')}else{document.body.classList.toggle('is-collapsed')}});
 $('mobileOverlay').addEventListener('click',()=>document.body.classList.remove('mobile-open'));
 $('newRole').addEventListener('change',()=>{$('newDepartmentGroup').hidden=$('newRole').value!=='department'});
 $('changePasswordForm').addEventListener('submit',async e=>{e.preventDefault();
  const pass=$('changePassword').value;
  if(pass!==$('confirmPassword').value){toast('Hai lần nhập mật khẩu mới không trùng nhau',true);return;}
  const button=e.target.querySelector('[type=submit]');button.disabled=true;
  try{const result=await postAction('profile',{action:'change_password',current_password:$('currentPassword').value,new_password:pass});
    e.target.reset();state.user=result.user;await loadApp();toast('Đã đổi mật khẩu thành công');
  }catch(ex){showError(ex);}finally{button.disabled=false;}
 });
 $('changeLogout').addEventListener('click',async()=>{try{await postAction('auth',{action:'logout'});}catch{}state.user=null;showLogin();});
 $('profileOpen').addEventListener('click',async()=>{try{const p=await api('profile');$('profileForm').reset();$('profilePhone').value=p.phone_number||'';
 $('profileCccdState').textContent=p.has_cccd?'CCCD đã lưu bảo mật. Để trống nếu không thay đổi.':'Chưa lưu CCCD';$('profileModal').hidden=false;}catch(e){showError(e);}});
 $('profileCancel').addEventListener('click',()=>{$('profileModal').hidden=true;$('profileForm').reset();});
 $('profileForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
 try{const r=await postAction('profile',{action:'update_recovery_contact',current_password:$('profileCurrentPassword').value,
   phone_number:$('profilePhone').value,cccd:$('profileCccd').value,clear_phone:$('profileClearPhone').checked,clear_cccd:$('profileClearCccd').checked});
   $('profileModal').hidden=true;e.target.reset();toast(r.message);
 }catch(error){showError(error);}finally{btn.disabled=false;}
 });
 $('contactCancel').addEventListener('click',()=>{$('contactModal').hidden=true;$('contactForm').reset();});
 $('contactForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
 try{const r=await postAction('users',{action:'update_contact',id:Number($('contactUserId').value),phone_number:$('contactPhone').value,
   cccd:$('contactCccd').value,clear_phone:$('contactClearPhone').checked,clear_cccd:$('contactClearCccd').checked});
   $('contactModal').hidden=true;e.target.reset();toast(r.message);await loadUsers();
 }catch(error){showError(error);}finally{btn.disabled=false;}
 });
 $('closeCredential').addEventListener('click',()=>{$('issuedUsername').value='';$('issuedPassword').value='';$('credentialModal').hidden=true;});
 $('cancelDepartmentEdit').addEventListener('click',resetDepartmentForm);
 $('cancelEmployeeEdit').addEventListener('click',resetEmployeeForm);
 $('departmentForm').addEventListener('submit',async e=>{
   e.preventDefault();const button=$('saveDepartmentBtn');button.disabled=true;
   try{const editing=Boolean($('editDepartmentId').value);
    await postAction('departments',{action:editing?'update':'create',id:Number($('editDepartmentId').value),code:$('departmentCode').value,name:$('departmentName').value});
    resetDepartmentForm();await refreshCatalogDepartments();await loadDepartments();toast('Đã lưu khoa/phòng');
   }catch(ex){showError(ex);}finally{button.disabled=false;}
 });
 $('departmentBody').addEventListener('click',async e=>{
   const edit=e.target.closest('[data-dept-edit]'),toggle=e.target.closest('[data-dept-status]');
   if(edit){const d=state.adminDepartments.find(x=>String(x.id)===edit.dataset.deptEdit);if(!d)return;
     $('editDepartmentId').value=d.id;$('departmentCode').value=d.code;$('departmentCode').disabled=true;
     $('departmentName').value=d.name;$('departmentFormTitle').textContent='Chỉnh sửa khoa/phòng';$('cancelDepartmentEdit').hidden=false;
     $('departmentName').focus();return;}
   if(toggle){const active=toggle.dataset.enable==='true';if(!confirm(active?'Kích hoạt lại khoa/phòng này?':'Ngừng sử dụng khoa/phòng? Nhân viên và tài khoản thuộc đơn vị này sẽ bị chặn truy cập; dữ liệu cũ được giữ.'))return;
    toggle.disabled=true;try{await postAction('departments',{action:'set_status',id:Number(toggle.dataset.deptStatus),is_active:active});
       await refreshCatalogDepartments();await loadDepartments();toast('Đã cập nhật trạng thái khoa/phòng');
    }catch(ex){showError(ex);}finally{toggle.disabled=false;}}
 });
 $('employeeForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;
  try{
    const departmentId=Number($('employeeDepartment').value);
    if(!Number.isSafeInteger(departmentId)||departmentId<1||!departments().some(d=>Number(d.id)===departmentId)){
      throw Error('Vui lòng chọn khoa/phòng hợp lệ trước khi lưu nhân viên.');
    }
    const id=$('editEmployeeId').value;
    const body={action:id?'update':'create',id:Number(id),employee_code:$('employeeCode').value,
      full_name:$('employeeName').value,job_title:$('employeeTitle').value,department_id:departmentId,
      phone_number:$('employeePhone').value,cccd:$('employeeCccd').value,
      clear_phone:$('employeeClearPhone').checked,clear_cccd:$('employeeClearCccd').checked};
    const r=await postAction('employees',body);
    // Mật khẩu tạm thời chỉ được server cấp một lần: hiện ngay, trước khi làm mới danh sách.
    showIssuedCredentials(r);
    resetEmployeeForm();
    toast(r.message);
    try{await loadEmployees();}catch(refreshError){console.error('Không thể tải lại danh sách nhân viên:',refreshError);}

  }catch(ex){showError(ex);}finally{btn.disabled=false;}
 });
 $('employeeBody').addEventListener('click',async e=>{
  const edit=e.target.closest('[data-emp-edit]'),toggle=e.target.closest('[data-emp-status]');
  if(edit){const r=state.adminEmployees.find(x=>String(x.id)===edit.dataset.empEdit);if(!r)return;
     $('editEmployeeId').value=r.id;$('employeeCode').value=r.employee_code;$('employeeCode').disabled=true;
     $('employeeName').value=r.full_name;$('employeeTitle').value=r.job_title||'';
     $('employeePhone').value=r.phone_number||'';$('employeeCccd').value='';$('employeeCccd').placeholder=r.has_cccd?'Đã lưu; để trống để giữ nguyên':'12 số (không bắt buộc)';
     $('employeeClearPhone').checked=false;$('employeeClearCccd').checked=false;
     $('employeeDepartment').value=r.department_id;$('employeeFormTitle').textContent='Chỉnh sửa nhân viên';$('cancelEmployeeEdit').hidden=false;
     $('employeeName').focus();return;}
  if(toggle){const active=toggle.dataset.enable==='true';if(!confirm(active?'Kích hoạt nhân viên và tài khoản?':'Ngừng nhân viên và khóa tài khoản đăng nhập?'))return;
    toggle.disabled=true;try{await postAction('employees',{action:'set_status',id:Number(toggle.dataset.empStatus),is_active:active});await loadEmployees();toast('Đã cập nhật trạng thái nhân viên');}
    catch(ex){showError(ex);}finally{toggle.disabled=false;}}
 });
 $('usersBody').addEventListener('click',async e=>{
  const reset=e.target.closest('[data-user-reset]'),toggle=e.target.closest('[data-user-status]'),editContact=e.target.closest('[data-user-contact]');
  if(editContact){const u=state.adminUsers.find(x=>String(x.id)===editContact.dataset.userContact);if(!u)return;
    $('contactForm').reset();$('contactUserId').value=u.id;$('contactTitle').textContent='Thông tin khôi phục – '+u.username;
    $('contactPhone').placeholder=u.phone_masked?'Đã lưu '+u.phone_masked+'; để trống để giữ':'Để trống nếu không có';
    $('contactCccd').placeholder=u.has_cccd?'Đã lưu; để trống để giữ':'12 chữ số (tùy chọn)';
    $('contactModal').hidden=false;return;}
  if(reset){if(!confirm('Bạn đã xác minh danh tính người dùng qua kênh độc lập? Cấp lại mật khẩu sẽ đăng xuất các phiên đang sử dụng. Tiếp tục?'))return;
   reset.disabled=true;try{const r=await postAction('users',{action:'reset_password',id:Number(reset.dataset.userReset)});await loadUsers();showIssuedCredentials(r);toast('Đã cấp lại mật khẩu');}catch(ex){showError(ex);}finally{reset.disabled=false;}}
  if(toggle){const active=toggle.dataset.enable==='true';if(!confirm(active?'Mở khóa tài khoản này?':'Khóa tài khoản này và kết thúc các phiên đăng nhập?'))return;
   toggle.disabled=true;try{await postAction('users',{action:'set_status',id:Number(toggle.dataset.userStatus),is_active:active});await loadUsers();toast('Đã cập nhật trạng thái tài khoản');}catch(ex){showError(ex);}finally{toggle.disabled=false;}}
 });
 $('newUserForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;try{const d=await api('users',{method:'POST',body:JSON.stringify({action:'create',username:$('newUsername').value,full_name:$('newFullName').value,role:$('newRole').value,department_code:$('newDepartment').value,phone_number:$('newPhone').value,cccd:$('newCccd').value})});toast(d.message);e.target.reset();$('newDepartmentGroup').hidden=false;showIssuedCredentials(d);await loadUsers();}catch(ex){toast(ex.message,true);}finally{btn.disabled=false;}});
}
bindEvents();
refreshEntryExcel = initEntryExcelImport({
 selection: entryParams,
 catalog: () => state.catalog,
 notify: toast,
 refresh: refreshCalculatedRatios,
 updateCounter: updateEntryCounter,
 getMonthReport: (year,month,department_code) => api('report?'+qs({year,month,period_type:'MONTH',department_code})),
 getInputValue: getEntryInputValue,
 setInputValue: setEntryInputValue,
 saveYearImport: payload => api('report-bulk',{method:'POST',body:JSON.stringify(payload)}),
 selectMonth: async month => {$('month').value=String(month);await loadEntry();},
 reload: loadEntry
}) || (() => {});
bootstrap();
