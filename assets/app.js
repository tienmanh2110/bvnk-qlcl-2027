const $ = id => document.getElementById(id);
const safe = (s) => String(s ?? '').replace(/[&<>"']/g, ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const state = {user:null,catalog:null,view:'dashboard',report:null,annualRows:[],loading:false};
const roleLabel = {admin:'Quản trị hệ thống',qlcl_manager:'Quản lý QLCL',department:'Nhân viên khoa/phòng'};
const statusLabel={NOT_STARTED:'Chưa nhập',DRAFT:'Bản nháp',SUBMITTED:'Đã gửi',APPROVED:'Đã duyệt',RETURNED:'Cần chỉnh sửa'};
const statusColor={NOT_STARTED:'tag-muted',DRAFT:'tag-yellow',SUBMITTED:'tag-blue',APPROVED:'tag-green',RETURNED:'tag-red'};
const titles={dashboard:['Tổng quan hệ thống','Theo dõi tiến độ nhập liệu các khoa/phòng','CHỈ SỐ CHẤT LƯỢNG'],entry:['Nhập báo cáo','Nhập chỉ số thuộc đơn vị phụ trách theo kỳ','NHẬP DỮ LIỆU'],history:['Báo cáo đã nhập','Theo dõi trạng thái báo cáo từng tháng','TRA CỨU BÁO CÁO'],annual:['Tổng hợp chỉ số năm','Bảng chỉ số theo 12 tháng và 4 quý','PHÂN TÍCH & TỔNG HỢP'],departments:['Quản lý khoa/phòng','Tạo, cập nhật và ngưng sử dụng đơn vị','QUẢN TRỊ HỆ THỐNG'],employees:['Quản lý nhân viên','Hồ sơ nhân viên và tài khoản tự động','QUẢN TRỊ NHÂN SỰ'],users:['Tài khoản & phân quyền','Quản lý người dùng và đơn vị phụ trách','QUẢN TRỊ HỆ THỐNG']};
let toaster;
function toast(msg,err=false){const t=$('toast');t.textContent=msg;t.className='toast show'+(err?' error':'');clearTimeout(toaster);toaster=setTimeout(()=>t.classList.remove('show'),4600);}
async function api(path,options={}){
 let response;try{response=await fetch('/api/'+path,{credentials:'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',...options});}catch{throw Error('Không thể kết nối đến máy chủ.');}
 let data={};try{data=await response.json();}catch{throw Error('Máy chủ trả về dữ liệu không hợp lệ.');}
 if(!response.ok){if(response.status===401&&state.user){state.user=null;showLogin();}if(data.code==='PASSWORD_CHANGE_REQUIRED'){showChangePassword();}throw Error(data.error||'Lỗi yêu cầu ('+response.status+')');}
 return data;
}
function qs(params){return new URLSearchParams(params).toString()}
function status(s){return `<span class="tag ${statusColor[s]||'tag-muted'}">${statusLabel[s]||safe(s)}</span>`}
function departments(){return state.catalog?.departments||[]}
function indicators(dept,cycle){return (state.catalog?.indicators||[]).filter(i=>i.department_code===dept&&(!cycle||i.period_type===cycle))}
function items(id){return state.catalog.items.filter(x=>String(x.indicator_id)===String(id))}
function fields(id){return state.catalog.fields.filter(x=>String(x.indicator_id)===String(id))}
function currentYear(){return Number($('year').value)}
function currentMonth(){return Number($('month').value)}
function manager(){return ['admin','qlcl_manager'].includes(state.user?.role)}
function setSelectOptions(id){const sel=$(id);const current=sel.value;sel.innerHTML=departments().map(d=>`<option value="${safe(d.code)}">${safe(d.name)}</option>`).join('');if(departments().some(x=>x.code===current))sel.value=current;else if(state.user?.department_code && departments().some(x=>x.code===state.user.department_code))sel.value=state.user.department_code;}
function showLogin(){ $('app').hidden=true;$('changePasswordScreen').hidden=true;$('loginScreen').hidden=false;document.body.classList.remove('mobile-open');}
function showChangePassword(){ $('app').hidden=true;$('loginScreen').hidden=true;$('changePasswordScreen').hidden=false;document.body.classList.remove('mobile-open');}
function showApp(){ $('app').hidden=false;$('loginScreen').hidden=true;$('changePasswordScreen').hidden=true;}
async function bootstrap(){
 for(let i=1;i<=12;i++){$('month').insertAdjacentHTML('beforeend',`<option value="${i}">Tháng ${i}</option>`)}
 $('month').value='1';
 try{const x=await api('auth');if(!x.user)throw Error('Vui lòng đăng nhập');state.user=x.user;if(state.user.must_change_password)showChangePassword();else await loadApp();}
 catch(e){showLogin(); if(!/đăng nhập/i.test(e.message))toast(e.message,true);}
}
async function loadApp(){
 const d=await api('catalog');state.catalog=d;state.user=d.user;
 $('userName').textContent=state.user.full_name;$('userRole').textContent=roleLabel[state.user.role]||state.user.role;
 $('userAvatar').textContent=(state.user.full_name||'A').trim().charAt(0).toUpperCase();
 for(const id of ['userNav','departmentNav','employeeNav'])$(id).hidden=state.user.role!=='admin';
 for(const id of ['entryDepartment','historyDepartment','annualDepartment','newDepartment'])setSelectOptions(id);
 if(!manager()){
   for(const id of ['entryDepartment','historyDepartment','annualDepartment']) $(id).disabled=true;
 }
 showApp();await navigate('dashboard');
}
async function navigate(view){
 if(['users','departments','employees'].includes(view)&&state.user?.role!=='admin'){toast('Chỉ Admin có quyền này',true);return;}
 state.view=view;
 document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!=='view-'+view);
 document.querySelectorAll('.nav-link').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
 $('pageTitle').textContent=titles[view][0];$('pageSubtitle').textContent=titles[view][1];$('pageEyebrow').textContent=titles[view][2];$('pageCrumb').textContent=titles[view][0];
 $('month').hidden=view==='annual'||['users','departments','employees','history'].includes(view);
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
 $('dashboardPeriodText').textContent=`Số liệu tháng ${currentMonth()}/${currentYear()}`;
 const d=await api('overview?'+qs({year:currentYear(),month:currentMonth()}));
 const rows=d.departments.filter(x=>Number(x.expected)>0);
 const total=rows.reduce((s,x)=>s+Number(x.expected),0), entered=rows.reduce((s,x)=>s+Number(x.entered),0);
 $('kpiDepartments').textContent=rows.length;
 $('kpiSubmitted').textContent=rows.filter(x=>['SUBMITTED','APPROVED'].includes(x.status)).length;
 $('kpiDraft').textContent=rows.filter(x=>x.status==='DRAFT'||x.status==='RETURNED').length;
 $('kpiPercent').textContent=total?Math.round(entered/total*100)+'%':'0%';
 $('progressBody').innerHTML=rows.map(r=>{
  const pc=r.expected?Math.min(100,Math.round(r.entered/r.expected*100)):0;
  return `<tr><td>${safe(r.name)}</td><td>${r.entered}/${r.expected} ô</td><td><div class="progress-cell"><div class="progress"><span style="width:${pc}%"></span></div><b>${pc}%</b></div></td><td>${status(r.status)}</td><td><button class="mini-btn" data-go-dept="${safe(r.code)}">Chi tiết →</button></td></tr>`;
 }).join('')||'<tr><td colspan="5" class="empty">Chưa có đơn vị báo cáo hằng tháng</td></tr>';
}
function entryParams(){return {department_code:$('entryDepartment').value,year:currentYear(),period_type:$('entryCycle').value,month:currentMonth()}}
async function loadEntry(){
 const p=entryParams();const inds=indicators(p.department_code,p.period_type);
 $('entryActions').hidden=!inds.length;
 if(!inds.length){$('reportState').innerHTML=status('NOT_STARTED');$('entryContent').innerHTML='<div class="empty-state panel">Đơn vị này không có chỉ số trong kỳ báo cáo đã chọn.</div>';return;}
 $('entryContent').innerHTML='<div class="empty-state panel">Đang tải dữ liệu từ Neon...</div>';
 const r=await api('report?'+qs(p));state.report=r;
 const valMap=new Map(r.values.map(v=>[`${v.item_id}:${v.field_id}`,v.value_number??v.value_text??'']));
 const noteMap=new Map(r.notes.map(n=>[String(n.item_id),n.note_text]));
 const locked=['SUBMITTED','APPROVED'].includes(r.report?.status);
 $('reportState').innerHTML=status(r.report?.status||'NOT_STARTED');
 $('entryContent').innerHTML=inds.map(i=>{
  const fs=fields(i.id);const its=items(i.id);
  const thead=fs.map(f=>`<th>${safe(f.label)}</th>`).join('');
  const rows=its.map(it=>{
    const controls=fs.map(f=>{
      const value=valMap.get(`${it.id}:${f.id}`)??'';
      const props=`data-indicator="${i.id}" data-item="${it.id}" data-field="${f.id}"`;
      return `<td><input ${props} ${locked?'disabled':''} type="${f.data_type==='TEXT'?'text':'number'}" ${f.data_type==='TEXT'?'':'step="any"'} value="${safe(value)}" aria-label="${safe(i.title)} - ${safe(it.label)} - ${safe(f.label)}" placeholder="—"></td>`;
    }).join('');
    return `<tr><td class="row-label">${safe(it.label)}</td>${controls}<td><input ${locked?'disabled':''} type="text" class="note-input" data-note-indicator="${i.id}" data-note-item="${it.id}" value="${safe(noteMap.get(String(it.id))||'')}" placeholder="Ghi chú (nếu có)"></td></tr>`;
  }).join('');
  return `<div class="panel indicator-card"><div class="indicator-header"><span class="indicator-num">CHỈ SỐ ${safe(i.code)}</span><div><h3>${safe(i.title)}</h3><p>${safe(i.department_name)} · ${p.period_type==='YEAR'?'Báo cáo theo năm':'Báo cáo tháng '+p.month}</p></div></div><div class="table-scroll"><table class="data-table entry-table"><thead><tr><th>Đơn vị / Hạng mục</th>${thead}<th>Ghi chú</th></tr></thead><tbody>${rows}</tbody></table></div><div class="indicator-meta">${its.length} dòng theo dõi · ${fs.length} trường dữ liệu · Nhập số thập phân bằng dấu chấm.</div></div>`;
 }).join('');
 $('saveBtn').hidden=locked;$('submitBtn').hidden=locked;
 $('reopenBtn').hidden=!locked||!manager();
 updateEntryCounter();
}
function updateEntryCounter(){const inputs=[...document.querySelectorAll('#entryContent input[data-field]')];const done=inputs.filter(x=>x.value.trim()!=='').length;$('entryCounter').textContent=`${done}/${inputs.length} ô đã nhập · ${entryParams().period_type==='MONTH'?'Tháng '+currentMonth(): 'Năm'} ${currentYear()}`;}
async function saveReport(action){
 const p=entryParams();
 const entries=[...document.querySelectorAll('#entryContent input[data-field]')].map(x=>({indicator_id:Number(x.dataset.indicator),item_id:Number(x.dataset.item),field_id:Number(x.dataset.field),value:x.value.trim()}));
 const notes=[...document.querySelectorAll('#entryContent input[data-note-item]')].map(x=>({indicator_id:Number(x.dataset.noteIndicator),item_id:Number(x.dataset.noteItem),text:x.value}));
 if(action==='submit'&&!confirm('Gửi báo cáo và khóa chỉnh sửa? Bạn chỉ có thể sửa khi người quản lý mở lại.'))return;
 const s=$('saveBtn'),t=$('submitBtn');s.disabled=t.disabled=true;
 try{const result=await api('report',{method:'POST',body:JSON.stringify({...p,entries,notes,action})});toast(result.message);await loadEntry();}catch(e){toast(e.message,true);}finally{s.disabled=t.disabled=false;}
}
async function reopen(){
 if(!confirm('Mở lại báo cáo đã gửi để cho phép chỉnh sửa?'))return;
 try{const x=await api('report',{method:'POST',body:JSON.stringify({...entryParams(),action:'return'})});toast(x.message);await loadEntry();}catch(e){toast(e.message,true);}
}
async function loadHistory(){
 const code=$('historyDepartment').value;
 const r=await api('annual?'+qs({department_code:code,year:currentYear()}));
 const lookup=new Map(r.statuses.map(x=>[`${x.period_type}:${x.period_no}`,x]));
 const periods=[...Array.from({length:12},(_,i)=>({type:'MONTH',no:i+1,label:`Tháng ${i+1}/${currentYear()}`}))];
 if(indicators(code,'YEAR').length)periods.push({type:'YEAR',no:0,label:`Báo cáo năm ${currentYear()}`});
 $('historyBody').innerHTML=periods.map(p=>{const v=lookup.get(`${p.type}:${p.no}`);return `<tr><td>${safe(p.label)}</td><td>${v?new Date(v.updated_at).toLocaleDateString('vi-VN'):'—'}</td><td>${status(v?.status||'NOT_STARTED')}</td><td><button class="mini-btn" data-go-period="${p.type}" data-go-month="${p.no}">Xem / Nhập →</button></td></tr>`}).join('');
}
function compactNumber(v){if(v===null||v===undefined||v==='')return '—';const n=Number(v);return Number.isFinite(n)?n.toLocaleString('vi-VN',{maximumFractionDigits:6}):String(v)}
function quarter(values, mode){
 if(!['SUM','AVERAGE','LAST_VALUE'].includes(mode))return '—';
 const nums=values.filter(v=>v!==null&&v!==undefined&&v!=='').map(Number).filter(Number.isFinite);
 if(!nums.length)return '—';
 if(mode==='SUM')return compactNumber(nums.reduce((a,b)=>a+b,0));
 if(mode==='AVERAGE')return compactNumber(nums.reduce((a,b)=>a+b,0)/nums.length);
 return compactNumber(nums.at(-1));
}
async function loadAnnual(){
 const code=$('annualDepartment').value;
 const result=await api('annual?'+qs({year:currentYear(),department_code:code}));
 const rec=new Map(result.values.map(v=>[`${v.item_id}:${v.field_id}:${v.period_type}:${v.period_no}`,v.value_number??v.value_text??'']));
 const target=new Map(result.targets.map(t=>[String(t.item_id),t]));
 const lines=[];
 let html='';
 for(const i of indicators(code)){
  const allItems=items(i.id),allFields=fields(i.id);
  html+=`<tr class="indicator-separator"><td colspan="21">Chỉ số ${safe(i.code)} — ${safe(i.title)} ${i.period_type==='YEAR'?'(theo năm)':''}</td></tr>`;
  for(const item of allItems)for(const field of allFields){
   const monthly=Array.from({length:12},(_,j)=>rec.get(`${item.id}:${field.id}:MONTH:${j+1}`)??'');
   const years=rec.get(`${item.id}:${field.id}:YEAR:0`)??'';
   const quarters=[0,1,2,3].map(j=>quarter(monthly.slice(j*3,j*3+3),i.quarter_rollup));
   const t=target.get(String(item.id));
   let tar='Chưa cấu hình';if(t&&t.comparison!=='UNSET'&&t.target_min!==null){
     const op={GTE:'≥',LTE:'≤',EQ:'=',BETWEEN:'Từ'}[t.comparison]||'';
     tar=t.comparison==='BETWEEN'?`${compactNumber(t.target_min)} – ${compactNumber(t.target_max)}`:`${op} ${compactNumber(t.target_min)}`;
   }
   const row=[item.label,field.label,...monthly.map(v=>v===''?'—':compactNumber(v)),...quarters,years===''?'—':compactNumber(years),tar,'Chưa đánh giá'];
   lines.push([`Chỉ số ${i.code} - ${i.title}`, ...row]);
   html+=`<tr><td>${safe(item.label)}</td><td>${safe(field.label)}</td>${row.slice(2).map(v=>`<td>${safe(v)}</td>`).join('')}</tr>`;
  }
 }
 $('annualBody').innerHTML=html||'<tr><td colspan="21" class="empty">Không có dữ liệu chỉ số</td></tr>';
 state.annualRows=lines;
}
function exportCsv(){
 const header=['Chỉ số','Khoa / Hạng mục','Trường dữ liệu',...Array.from({length:12},(_,i)=>'Tháng '+(i+1)),'Quý I','Quý II','Quý III','Quý IV','Giá trị năm','Mục tiêu','Đánh giá'];
 const arr=[header,...state.annualRows];
 const csv='\uFEFF'+arr.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`BVNK_QLCL_${$('annualDepartment').value}_${currentYear()}.csv`;a.click();URL.revokeObjectURL(url);
}
async function loadUsers(){
 const r=await api('users');
 $('usersBody').innerHTML=r.users.map(u=>`<tr><td><strong>${safe(u.full_name)}</strong>${u.employee_code?`<div class="muted-small">NV: ${safe(u.employee_code)}</div>`:''}</td><td>${safe(u.username)}</td><td>${safe(roleLabel[u.role]||u.role)}</td><td>${safe(u.department_name||'Toàn hệ thống')}</td><td>${statusFlag(u.is_active&&u.department_active!==false&&u.employee_active!==false)}${u.is_active&&!u.department_active?'<div class="muted-small">Khoa/phòng đã khóa</div>':''}${u.must_change_password?'<div class="muted-small">Cần đổi mật khẩu</div>':''}</td><td><div class="table-actions">${u.role==='admin'?'':`<button class="mini-btn" type="button" data-user-reset="${u.id}">Cấp lại mật khẩu</button><button class="mini-btn ${u.is_active?'danger-btn':''}" type="button" data-user-status="${u.id}" data-enable="${u.is_active?'false':'true'}">${u.is_active?'Khóa':'Kích hoạt'}</button>`}</div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Chưa có tài khoản</td></tr>';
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
 const r=await api('catalog');state.catalog=r;
 for(const id of ['entryDepartment','historyDepartment','annualDepartment','newDepartment','employeeDepartment'])setSelectOptions(id);
}
async function loadDepartments(){
 const r=await api('departments');
 $('departmentBody').innerHTML=r.departments.map(d=>`<tr><td><strong>${safe(d.code)}</strong><div>${safe(d.name)}</div></td><td>${d.employee_count}</td><td>${d.account_count}</td><td>${d.indicator_count}</td><td>${d.report_count}</td><td>${statusFlag(d.is_active)}</td><td><div class="table-actions"><button class="mini-btn" type="button" data-dept-edit="${d.id}">Sửa</button><button class="mini-btn ${d.is_active?'danger-btn':''}" type="button" data-dept-status="${d.id}" data-enable="${d.is_active?'false':'true'}">${d.is_active?'Ngừng sử dụng':'Kích hoạt'}</button></div></td></tr>`).join('');
 state.adminDepartments=r.departments;
}
async function loadEmployees(){
 const r=await api('employees');
 state.adminEmployees=r.employees;
 setSelectOptions('employeeDepartment');
 $('employeeBody').innerHTML=r.employees.map(e=>`<tr><td><strong>${safe(e.employee_code)}</strong></td><td>${safe(e.full_name)}<div class="muted-small">${safe(e.job_title||'')}</div></td><td>${safe(e.department_name)}</td><td>${safe(e.username)}${e.account_active?'':' <span class="muted-small">(tài khoản khóa)</span>'}</td><td>${statusFlag(e.is_active)}</td><td><div class="table-actions"><button class="mini-btn" type="button" data-emp-edit="${e.id}">Sửa</button><button class="mini-btn ${e.is_active?'danger-btn':''}" type="button" data-emp-status="${e.id}" data-enable="${e.is_active?'false':'true'}">${e.is_active?'Ngừng':'Kích hoạt'}</button></div></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Chưa có nhân viên</td></tr>';
}
async function postAction(endpoint,payload){return api(endpoint,{method:'POST',body:JSON.stringify(payload)});}
function showError(ex){toast(ex.message||'Thao tác không thành công',true);}

function bindEvents(){
 $('loginForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const d=await api('auth',{method:'POST',body:JSON.stringify({action:'login',username:$('loginUsername').value,password:$('loginPassword').value})});state.user=d.user;$('loginPassword').value='';if(state.user.must_change_password)showChangePassword();else await loadApp();toast('Đăng nhập thành công');}catch(err){toast(err.message,true);}finally{b.disabled=false;}});
 $('logoutBtn').addEventListener('click',async()=>{try{await api('auth',{method:'POST',body:JSON.stringify({action:'logout'})});}catch{}state.user=null;showLogin();});
 document.querySelectorAll('.nav-link').forEach(x=>x.addEventListener('click',()=>navigate(x.dataset.view)));
 $('year').addEventListener('change',()=>navigate(state.view));$('month').addEventListener('change',()=>{if(state.view==='dashboard'||state.view==='entry')navigate(state.view)});
 $('entryDepartment').addEventListener('change',loadEntry);$('entryCycle').addEventListener('change',loadEntry);$('reloadEntry').addEventListener('click',loadEntry);
 $('historyDepartment').addEventListener('change',loadHistory);$('annualDepartment').addEventListener('change',loadAnnual);
 $('entryContent').addEventListener('input',updateEntryCounter);
 $('saveBtn').addEventListener('click',()=>saveReport('save'));
 $('submitBtn').addEventListener('click',()=>saveReport('submit'));
 $('reopenBtn').addEventListener('click',reopen);
 $('exportCsv').addEventListener('click',exportCsv);
 $('progressBody').addEventListener('click',e=>{const btn=e.target.closest('[data-go-dept]');if(btn){$('entryDepartment').value=btn.dataset.goDept;$('entryCycle').value='MONTH';navigate('entry')}});
 $('historyBody').addEventListener('click',e=>{const btn=e.target.closest('[data-go-period]');if(btn){$('entryDepartment').value=$('historyDepartment').value;$('entryCycle').value=btn.dataset.goPeriod;if(btn.dataset.goPeriod==='MONTH')$('month').value=btn.dataset.goMonth;navigate('entry')}});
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
  try{const id=$('editEmployeeId').value,body={action:id?'update':'create',id:Number(id),employee_code:$('employeeCode').value,
    full_name:$('employeeName').value,job_title:$('employeeTitle').value,department_id:Number($('employeeDepartment').value)};
    const r=await postAction('employees',body);resetEmployeeForm();await loadEmployees();showIssuedCredentials(r);toast(r.message);
  }catch(ex){showError(ex);}finally{btn.disabled=false;}
 });
 $('employeeBody').addEventListener('click',async e=>{
  const edit=e.target.closest('[data-emp-edit]'),toggle=e.target.closest('[data-emp-status]');
  if(edit){const r=state.adminEmployees.find(x=>String(x.id)===edit.dataset.empEdit);if(!r)return;
     $('editEmployeeId').value=r.id;$('employeeCode').value=r.employee_code;$('employeeCode').disabled=true;
     $('employeeName').value=r.full_name;$('employeeTitle').value=r.job_title||'';
     $('employeeDepartment').value=r.department_id;$('employeeFormTitle').textContent='Chỉnh sửa nhân viên';$('cancelEmployeeEdit').hidden=false;
     $('employeeName').focus();return;}
  if(toggle){const active=toggle.dataset.enable==='true';if(!confirm(active?'Kích hoạt nhân viên và tài khoản?':'Ngừng nhân viên và khóa tài khoản đăng nhập?'))return;
    toggle.disabled=true;try{await postAction('employees',{action:'set_status',id:Number(toggle.dataset.empStatus),is_active:active});await loadEmployees();toast('Đã cập nhật trạng thái nhân viên');}
    catch(ex){showError(ex);}finally{toggle.disabled=false;}}
 });
 $('usersBody').addEventListener('click',async e=>{
  const reset=e.target.closest('[data-user-reset]'),toggle=e.target.closest('[data-user-status]');
  if(reset){if(!confirm('Cấp lại mật khẩu sẽ đăng xuất các phiên đang sử dụng của tài khoản này. Tiếp tục?'))return;
   reset.disabled=true;try{const r=await postAction('users',{action:'reset_password',id:Number(reset.dataset.userReset)});await loadUsers();showIssuedCredentials(r);toast('Đã cấp lại mật khẩu');}catch(ex){showError(ex);}finally{reset.disabled=false;}}
  if(toggle){const active=toggle.dataset.enable==='true';if(!confirm(active?'Mở khóa tài khoản này?':'Khóa tài khoản này và kết thúc các phiên đăng nhập?'))return;
   toggle.disabled=true;try{await postAction('users',{action:'set_status',id:Number(toggle.dataset.userStatus),is_active:active});await loadUsers();toast('Đã cập nhật trạng thái tài khoản');}catch(ex){showError(ex);}finally{toggle.disabled=false;}}
 });
 $('newUserForm').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;try{const d=await api('users',{method:'POST',body:JSON.stringify({action:'create',username:$('newUsername').value,full_name:$('newFullName').value,role:$('newRole').value,department_code:$('newDepartment').value})});toast(d.message);e.target.reset();$('newDepartmentGroup').hidden=false;showIssuedCredentials(d);await loadUsers();}catch(ex){toast(ex.message,true);}finally{btn.disabled=false;}});
}
bindEvents();bootstrap();
