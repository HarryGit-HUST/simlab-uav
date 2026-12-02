import {askForm} from './project-editor.mjs';
const $=id=>document.getElementById(id),el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
let environments=[], publicEntry=false, v2=false, quickLoginRoles=[], filter='all';
let user=null,role='student',authMode='login',activeCourse=null,invite=null,toastTimer;
function feedback(text,bad=false){clearTimeout(toastTimer);$('feedback').textContent=text;$('feedback').hidden=!text;$('feedback').dataset.error=bad;toastTimer=setTimeout(()=>$('feedback').hidden=true,bad?8000:3500);}
function inline(id,e){$(id).textContent=e?.message||String(e);$(id).hidden=false;}
async function api(path,options={}){const r=await fetch(path,options),b=await r.json();if(!r.ok){const e=Error(typeof b.detail==='string'?b.detail:'操作未完成，请重试');e.status=r.status;throw e;}return b;}
const post=(path,body={})=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function guard(fn){return()=>Promise.resolve().then(fn).catch(e=>feedback(e.message,true));}
function returnPath(){const q=new URLSearchParams(location.search).get('return');if(!q)return './';try{const u=new URL(q,location.href);return u.origin===location.origin?u.pathname+u.search:'./';}catch{return './';}}
function enterCourse(id){location.href='./courses.html?'+new URLSearchParams({course:id,...(user?.role==='student'?{view:'student'}:{})});}
function setAuthMode(mode){authMode=mode;const login=mode==='login',register=mode==='register',forgot=mode==='forgot';$('email-v2-label').hidden=!(v2&&(register||forgot));$('email-v2').required=v2&&(register||forgot);$('username').closest('label').hidden=forgot;$('username').required=!forgot;$('password').closest('label').hidden=forgot;$('password').required=!forgot;$('name-label').hidden=!register;$('display-name').required=register;$('quick-login').hidden=!quickLoginRoles.includes(role)||!login;$('password').minLength=register?8:1;$('password').autocomplete=register?'new-password':'current-password';$('auth-title').textContent=({teacher:'教师',student:'学生',admin:'管理员'}[role])+(register?'注册':forgot?'重置密码':'登录');$('auth-submit').textContent=register?'注册':forgot?'发送重置邮件':'登录';$('login-tab').classList.toggle('active',login);$('register-tab').classList.toggle('active',register);$('forgot-v2').classList.toggle('active',forgot);$('auth-error').hidden=true;}
function openAuth(selected){role=selected;$('register-tab').hidden=selected==='admin'||v2&&selected!=='student';$('forgot-v2').hidden=!v2;$('quick-login').hidden=!quickLoginRoles.includes(selected);$('quick-login').textContent='略过登录（直接进入'+({teacher:'教师端',student:'学生端',admin:'管理员'}[selected])+'）';setAuthMode('login');$('auth-dialog').showModal();$('username').focus();}
$('workbench-link').onclick=e=>{e.preventDefault();const box=$('lab-options');box.replaceChildren();for(const env of environments){const a=el('a',env.name,'environment-link');a.href=publicEntry&&env.url==='/'?'/lab/arm':env.url;box.append(a);}const ws=el('a','ROS 与系统容器','environment-link');ws.href='./static/workspace/index.html?standalone=1';box.append(ws);$('lab-dialog').showModal();};$('close-labs').onclick=()=>$('lab-dialog').close();
$('admin-entry').onclick=()=>openAuth('admin');$('teacher-entry').onclick=()=>openAuth('teacher');$('student-entry').onclick=()=>openAuth('student');$('close-auth').onclick=()=>$('auth-dialog').close();$('login-tab').onclick=()=>setAuthMode('login');$('register-tab').onclick=()=>setAuthMode('register');$('forgot-v2').onclick=()=>setAuthMode('forgot');
$('quick-login').onclick=async()=>{$('quick-login').disabled=true;$('auth-error').hidden=true;try{const b=await post('/api/auth/quick-login',{role});user=b.user;$('password').value='';$('auth-dialog').close();const target=returnPath();if(target!=='./')location.href=target;else{history.replaceState(null,'','./');await dashboard();}}catch(e){inline('auth-error',e);}finally{$('quick-login').disabled=false;}};
$('auth-form').onsubmit=async e=>{e.preventDefault();$('auth-submit').disabled=true;$('auth-error').hidden=true;try{const b=await post('/api/auth/'+authMode,{username:$('username').value.trim(),password:$('password').value,role,...(authMode==='register'?{name:$('display-name').value.trim()}:{}) ,...(v2&&authMode!=='login'?{email:$('email-v2').value.trim()}:{})});if(v2&&authMode!=='login'){const message=authMode==='register'?'请打开邮箱验证，再回来登录。':'如果邮箱已验证，稍后会收到重置链接。';$('password').value='';$('auth-dialog').close();feedback(message);return;}user=b.user;$('password').value='';$('auth-dialog').close();const target=returnPath();if(target!=='./')location.href=target;else{history.replaceState(null,'','./');await dashboard();}}catch(e){inline('auth-error',e);}finally{$('auth-submit').disabled=false;}};
$('logout').onclick=guard(async()=>{await post('/api/auth/logout');user=null;history.replaceState(null,'','./');await dashboard();});
function welcome(){$('admin-panel').hidden=true;$('admin-entry').hidden=false;$('welcome').hidden=false;$('dashboard').hidden=true;$('profile-v2').hidden=true;$('logout').hidden=true;$('account-label').hidden=true;}
async function dashboard(initial){
 if(!user){welcome();return;}
 if(user?.role==='admin'){await adminDashboard();return;}
 const teacher=user?.role==='teacher';
 const b=initial||await api(user?'/api/classroom':'/api/courses');
 let courses=[...(Array.isArray(b)?b:b.courses)];
 const rank=c=>c.id==='uav-zero-to-mission'?3:c.id.startsWith('px4')?2:1;
 courses.sort((a,b)=>rank(b)-rank(a));
 let membership={}, favorites=[];
 if(v2&&user?.role==='student'){const mine=await api('/api/v2/my-courses');membership=mine.memberships;favorites=mine.favorites;
   if(filter==='saved')courses=courses.filter(c=>favorites.includes(c.id));
   if(filter==='enrolled')courses=courses.filter(c=>membership[c.id]&&membership[c.id]!=='withdrawn');}
 $('catalog-v2').hidden=!v2||!user;$('import-v2').hidden=!teacher;
 $('catalog-v2').querySelectorAll('[data-filter]').forEach(btn=>{btn.hidden=user?.role!=='student';btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter));});
 $('profile-v2').hidden=!v2||!user||user.role==='admin';
 $('welcome').hidden=!!user;$('dashboard').hidden=false;$('admin-panel').hidden=true;
 $('admin-entry').hidden=!!user;$('environment-entry').hidden=!teacher;
 $('logout').hidden=!user;$('account-label').hidden=!user;
 $('account-label').textContent=user?user.name:'';
 $('dashboard-title').textContent=teacher?'我的课程':'课程';
 $('create-course').hidden=!teacher;$('join-form').hidden=!user||teacher;$('join-option').hidden=!user||teacher;
 const grid=$('course-grid');grid.replaceChildren();
 for(const c of courses){
  const card=el('article','','course-card');card.append(el('h2',c.title));
  const state=teacher?(c.deleted?'回收站':c.is_published?(c.visibility==='members'?'仅限邀请':'公开选课'):'未发布'):(!c.is_published?'已撤回':c.enrolled?'已选':'');
  card.append(el('div',c.page_count+' 页'+(state?' · '+state:''),'course-meta'));
  const actions=el('div','','card-actions'),open=el('button',teacher?'编辑课程':user?(c.enrolled?'进入课程':'选择课程'):'查看课程','primary');
  open.onclick=guard(async()=>{if(user?.role==='student'&&!c.enrolled)await post('/api/catalog/courses/'+c.id+'/enroll');enterCourse(c.id);});actions.append(open);
  if(v2&&!teacher&&c.summary_only)open.hidden=true;
  if(v2&&user?.role==='student'){
    if(!c.summary_only&&c.is_published){open.textContent=c.enrolled?'进入课程':'查看课程';open.onclick=()=>enterCourse(c.id);}
    const enrolled=membership[c.id], saved=favorites.includes(c.id);
    if(c.is_published){const star=el('button',saved?'取消收藏':'收藏');star.onclick=guard(async()=>{await api('/api/v2/courses/'+c.id+'/favorite',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:!saved})});await dashboard();});actions.append(star);}
    if(c.is_published||enrolled==='approved'||enrolled==='pending'){const withdrawing=enrolled==='approved'||enrolled==='pending';const join=el('button',enrolled==='approved'?'退课':enrolled==='pending'?'取消申请':c.visibility==='members'?'申请报名':'报名',withdrawing?'':'primary');join.onclick=guard(async()=>{const result=await post('/api/v2/courses/'+c.id+'/enrollment',{action:withdrawing?'withdraw':'apply'});feedback(result.state==='pending'?'已提交报名申请':result.state==='approved'?'已报名':'已取消');await dashboard();});actions.append(join);}
  }
  if(teacher){const members=el('button','学生');members.onclick=guard(()=>showMembers(c));actions.append(members);}
  card.append(actions);grid.append(card);
 }
 $('empty-courses').hidden=!!courses.length;$('empty-title').textContent=teacher?'还没有课程':'暂无课程';
 $('empty-hint').hidden=true;$('start-example').hidden=!teacher;
 let keys={};try{keys=JSON.parse(localStorage.getItem('simlab.course.keys')||'{}');}catch{}
 $('recover-courses').hidden=!teacher||!Object.keys(keys).length;
}

function openCreate(){if(user?.role!=='teacher')return;$('create-error').hidden=true;$('create-dialog').showModal();$('course-title').focus();}
$('create-course').onclick=openCreate;$('start-example').onclick=openCreate;$('close-create').onclick=()=>$('create-dialog').close();
$('create-form').onsubmit=async e=>{e.preventDefault();$('confirm-create').disabled=true;$('create-error').hidden=true;try{const template=$('course-template').value,body=template==='blank'?{pages:[{id:crypto.randomUUID().replaceAll('-','').slice(0,12),title:'第一课',blocks:[]}]}:await api('/api/courses/'+template);body.title=$('course-title').value.trim();body.description=body.description||'';const saved=await post('/api/courses',body);enterCourse(saved.id);}catch(e){inline('create-error',e);}finally{$('confirm-create').disabled=false;}};
$('join-form').onsubmit=async e=>{e.preventDefault();$('join-course').disabled=true;try{const b=await post('/api/classroom/join',{code:$('join-code').value});$('join-code').value='';await dashboard();feedback('已加入课程');}catch(e){feedback(e.message,true);}finally{$('join-course').disabled=false;}};
async function showMembers(c){activeCourse=c;invite=await api('/api/classroom/courses/'+c.id);$('members-title').textContent=c.title;$('members-error').hidden=true;drawMembers();$('members-dialog').showModal();}
function drawMembers(){const isUrl=activeCourse.visibility==='public';$('invite-code').textContent=isUrl?location.origin+'./courses.html?'+new URLSearchParams({course:activeCourse.id,view:'student'}):(invite.join_code||'');$('invite-code').dataset.url=String(isUrl);$('rotate-code').hidden=isUrl;$('member-count').textContent=invite.students.length+' 人';$('no-members').hidden=!!invite.students.length;const list=$('member-list');list.replaceChildren();for(const s of invite.students){const li=el('li');li.append(el('span',s.name),el('small',new Date(s.joined*1000).toLocaleDateString('zh-CN')+' 加入'));list.append(li);}}
$('close-members').onclick=()=>$('members-dialog').close();$('copy-invite').onclick=async()=>{try{await navigator.clipboard.writeText(activeCourse.visibility==='public'?`课程「${activeCourse.title}」\n${new URL('./courses.html',location.href).href}?${new URLSearchParams({course:activeCourse.id,view:'student'})}`:`加入课程「${activeCourse.title}」\n${new URL('./',location.href).href}\n加入码：${invite.join_code}`);$('copy-invite').textContent='已复制';setTimeout(()=>$('copy-invite').textContent='复制邀请',1800);}catch{inline('members-error',Error('无法访问剪贴板，请复制上方加入码。'));}};
$('rotate-code').onclick=async()=>{$('rotate-code').disabled=true;try{invite=await post('/api/classroom/courses/'+activeCourse.id+'/rotate');drawMembers();}catch(e){inline('members-error',e);}finally{$('rotate-code').disabled=false;}};
$('recover-courses').onclick=guard(async()=>{let keys={};try{keys=JSON.parse(localStorage.getItem('simlab.course.keys')||'{}');}catch{}let count=0;for(const[course_id,edit_token]of Object.entries(keys)){try{await post('/api/classroom/claim',{course_id,edit_token});count++;}catch{}}await dashboard();feedback(count?`已恢复 ${count} 门课程`:'没有可恢复的本机课程');});
(async()=>{
 const [registry,identity]=await Promise.all([api('/api/environments'),api('/api/auth/me')]);
 environments=registry.templates;publicEntry=!!identity.guest_flight;
 for(const env of environments){if(!env.template)continue;const option=el('option',env.name);option.value=env.template;$('course-template').append(option);}
 $('course-template').value='blank';user=identity.user;v2=identity.v2===true;quickLoginRoles=Array.isArray(identity.quick_login_roles)?identity.quick_login_roles:(identity.quick_login?['admin','teacher','student']:[]);await dashboard();
 const link=new URLSearchParams(location.hash.slice(1));
 if(v2&&(link.has('verify')||link.has('reset'))){history.replaceState(null,'',location.pathname+location.search);try{
   if(link.has('verify')){await post('/api/auth/verify',{token:link.get('verify')});feedback('邮箱已验证，可以登录');}
   else{const answer=await askForm('重置密码',[{name:'password',label:'新密码（至少 8 位）',type:'password'}]);if(answer){await post('/api/auth/reset',{...answer,token:link.get('reset')});feedback('密码已重置');}}
 }catch(e){feedback(e.message,true);}}
 if(!user){const selected=new URLSearchParams(location.search).get('role');if(['teacher','student','admin'].includes(selected))openAuth(selected);}
})().catch(e=>{welcome();feedback(e.message,true);});

async function environmentDialog(){const data=await api('/api/catalog/environments');$('environment-base').replaceChildren();for(const b of data.bases){const o=el('option',b.name);o.value=b.id;$('environment-base').append(o);}$('environment-list').replaceChildren();for(const e of data.items){const row=el('p',e.name+' · '+new Date(e.created*1000).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}));$('environment-list').append(row);}$('environment-base').onchange=()=>{$('environment-limits').hidden=data.bases.find(b=>b.id===$('environment-base').value)?.runtime!=='flight';};$('environment-base').onchange();$('environment-error').hidden=true;$('environment-publish').showModal();}
$('environment-entry').onclick=guard(environmentDialog);$('admin-environment-entry').onclick=guard(environmentDialog);$('environment-close').onclick=()=>$('environment-publish').close();$('environment-form').onsubmit=async e=>{e.preventDefault();$('environment-submit').disabled=true;try{await post('/api/catalog/environments',{name:$('environment-name').value,base_id:$('environment-base').value,config:$('environment-limits').hidden?{}:{max_altitude:Number($('environment-altitude').value),max_distance:Number($('environment-distance').value),duration:Number($('environment-duration').value)}});$('environment-publish').close();feedback('环境版本已发布，可在课程实验中选择');}catch(e){inline('environment-error',e);}finally{$('environment-submit').disabled=false;}};
async function adminDashboard(){$('profile-v2').hidden=true;$('mail-v2').hidden=!v2;const data=await api('/api/admin');$('welcome').hidden=true;$('dashboard').hidden=true;$('admin-panel').hidden=false;$('admin-entry').hidden=true;$('logout').hidden=false;$('account-label').hidden=false;$('account-label').textContent=user.name==='系统管理员'?user.name:'系统管理员 · '+user.name;const users=$('admin-users');users.replaceChildren();for(const u of data.users){const row=el('div','','admin-row');row.append(el('span',u.name+' · '+u.username));const select=el('select');select.setAttribute('aria-label','账号 '+u.username+' 的角色');for(const [id,name] of [['admin','系统管理员'],['teacher','教师'],['student','学生']]){const o=el('option',name);o.value=id;select.append(o);}select.value=u.role;select.onchange=guard(async()=>{await post('/api/admin/users/'+u.id+'/role',{role:select.value});feedback('角色已更新，对方需重新登录');await adminDashboard();});row.append(select);users.append(row);}const bases=$('admin-bases');bases.replaceChildren();for(const b of data.bases){const row=el('div','','admin-row');row.append(el('span',b.name));const button=el('button',b.enabled?'停用':'启用');button.onclick=guard(async()=>{await post('/api/admin/bases/'+b.id,{enabled:!b.enabled});await adminDashboard();});row.append(button);bases.append(row);}$('admin-usage').textContent='当前运行 '+data.active_labs.length+' 个实验室';void storageUsage().catch(e=>{$('storage-total').textContent=e.message;});}

async function storageUsage(){const d=await api('/api/admin/storage'),gib=n=>(n/1024**3).toFixed(2);$('storage-total').textContent='项目文件 '+gib(d.project_bytes)+' GiB · Docker 分层 '+(d.docker.gross_bytes===undefined?'暂不可用':gib(d.docker.gross_bytes)+' GiB');$('storage-detail').textContent='服务器剩余 '+gib(d.disk.free)+' GiB';for(const [id,key] of [['storage-platform','platform_gib'],['storage-reserve','reserve_gib'],['storage-data','data_mib'],['storage-student','student_results_mib']])$(id).value=d.limits[key];}
$('storage-refresh').onclick=guard(storageUsage);$('storage-form').onsubmit=async e=>{e.preventDefault();try{await post('/api/admin/storage',{platform_gib:Number($('storage-platform').value),reserve_gib:Number($('storage-reserve').value),data_mib:Number($('storage-data').value),student_results_mib:Number($('storage-student').value)});feedback('存储限额已保存，不删除已有数据');await storageUsage();}catch(e){feedback(e.message,true);}};

for(const button of document.querySelectorAll('[data-filter]'))button.onclick=guard(async()=>{filter=button.dataset.filter;await dashboard();});
$('profile-v2').onclick=guard(async()=>{const current=await api('/api/profile');
  const value=await askForm('个人资料',[['username','用户名'],['name','显示名'],['email','邮箱'],['class_name','班级'],['contact','联系方式'],['bio','个人简介']].map(([name,label])=>({name,label,value:current[name]||'',required:['username','name'].includes(name),type:name==='email'?'email':name==='bio'?'textarea':'text'})));
  if(value){await api('/api/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});user=await api('/api/profile');await dashboard();feedback(value.email!==current.email||value.email&&!current.verified?'已保存，请验证邮箱':'个人资料已保存');}});
$('import-v2').onclick=guard(async()=>{const value=await askForm('导入课件',[{name:'file',label:'Markdown 或课件 ZIP',type:'file'}],'生成草稿');if(!value)return;
 const doc=await api('/api/v2/import?'+new URLSearchParams({name:value.file.name}),{method:'POST',body:value.file});enterCourse(doc.id);});

$('mail-v2').onclick=guard(async()=>{const r=await api('/api/admin/email-queue');
  const dialog=document.createElement('dialog');dialog.className='v2-dialog';dialog.append(el('h2','邮件记录'));
  const close=el('button','关闭');close.onclick=()=>dialog.close();dialog.append(close);
  for(const item of r.items){const row=el('div','','v2-review');row.append(el('span',item.subject+' · '+({pending:'待发送',sent:'已发送',failed:'发送失败'}[item.state]||item.state)));
    if(item.state==='failed'){const retry=el('button','重试');retry.onclick=guard(async()=>{await post('/api/admin/email-queue/'+item.id+'/retry');retry.disabled=true;retry.textContent='已加入发送队列';});row.append(retry);}dialog.append(row);}
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();});
