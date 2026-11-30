import {editProject,describeEnvironment} from '../project-editor.mjs';
import * as THREE from '../three.module.min.js';
import {buildQuadrotor,createContactShadow,createStudioEnvironment} from './quadrotor-model.mjs';
let project=null;
const standalone=new URLSearchParams(location.search).get('standalone')==='1';
const $=id=>document.getElementById(id);let access=null,ws=null,state=null,alive=false,notified=false,retry=0,reconnectTimer=0,disposed=false,logs=[],samples=[],busy=false,initialCheckPassed=false;
const scene=new THREE.Scene();scene.background=new THREE.Color('#f5f5f7');const camera=new THREE.PerspectiveCamera(42,1,.1,100);camera.up.set(0,0,1);camera.position.set(8,-10,7);camera.lookAt(0,0,1);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;renderer.outputColorSpace=THREE.SRGBColorSpace;$('stage').append(renderer.domElement);
scene.environment=createStudioEnvironment(renderer);
scene.add(new THREE.HemisphereLight(0xffffff,0xd0d7e2,1.45));const sun=new THREE.DirectionalLight(0xffffff,1.55);sun.position.set(5,-7,12);scene.add(sun);
const grid=new THREE.GridHelper(24,24,0xcbd2dc,0xe4e8ef);grid.rotation.x=Math.PI/2;scene.add(grid);
const quad=buildQuadrotor({scale:.74});const drone=quad.root;scene.add(drone);
const shadow=createContactShadow(.62);scene.add(shadow);
let line=null,obstacleGroup=new THREE.Group();scene.add(obstacleGroup);
const waypoint=new THREE.Mesh(new THREE.SphereGeometry(.13,16,12),new THREE.MeshBasicMaterial({color:0xd97706}));
waypoint.visible=false;scene.add(waypoint);
const trail=[];
let camMode='orbit',drag=null,yaw=-.9,pitch=.55,distance=12.5,sceneCenter=[0,0],sceneSpan=9;
function applyCamera(){
  if(camMode==='top'){
    camera.position.set(sceneCenter[0],sceneCenter[1]-0.01,Math.max(11,sceneSpan*1.35,distance*1.15));camera.lookAt(sceneCenter[0],sceneCenter[1],0);
  }else if(camMode==='follow'){
    const t=drone.position;
    camera.position.set(t.x+4.2*Math.cos(yaw),t.y+4.2*Math.sin(yaw),Math.max(1.2,t.z+2.2));camera.lookAt(t.x,t.y,t.z+.1);
  }else{
    const tx=sceneCenter[0]*0.55,ty=sceneCenter[1]*0.55;
    camera.position.set(tx+distance*Math.cos(pitch)*Math.cos(yaw),ty+distance*Math.cos(pitch)*Math.sin(yaw),distance*Math.sin(pitch));camera.lookAt(tx,ty,1);
  }
}
function render(){applyCamera();renderer.render(scene,camera);}
const observer=new ResizeObserver(()=>{const w=$('stage').clientWidth,h=$('stage').clientHeight;if(w&&h){renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();render();}plot();});observer.observe($('stage'));
renderer.domElement.onpointerdown=e=>{drag=[e.clientX,e.clientY];renderer.domElement.setPointerCapture(e.pointerId);};renderer.domElement.onpointerup=()=>drag=null;renderer.domElement.onpointermove=e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.008;if(camMode==='orbit')pitch=Math.max(.15,Math.min(1.42,pitch+(e.clientY-drag[1])*.008));drag=[e.clientX,e.clientY];render();};renderer.domElement.onwheel=e=>{e.preventDefault();distance=Math.max(4,Math.min(30,distance+e.deltaY*.01));render();};
document.querySelectorAll('.cam-modes button').forEach(btn=>{btn.onclick=()=>{camMode=btn.dataset.cam;document.querySelectorAll('.cam-modes button').forEach(b=>b.classList.toggle('active',b===btn));render();};});
function renderObstacles(list,goal){
  obstacleGroup.clear();
  let minX=0,maxX=0,minY=0,maxY=0;
  const include=(x,y)=>{if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;};
  if(Array.isArray(list)&&list.length){
    const matBox=new THREE.MeshStandardMaterial({color:0x64748b,roughness:.55,metalness:.08,transparent:true,opacity:.26});
    const matEdge=new THREE.LineBasicMaterial({color:0x475569,transparent:true,opacity:.55});
    for(const o of list){
      // NED (x=North, y=East) -> Three.js (X=East, Y=North, Z=Up)
      const geo=new THREE.BoxGeometry(o.sy,o.sx,o.h);
      const mesh=new THREE.Mesh(geo,matBox);mesh.position.set(o.y,o.x,o.h/2);
      const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geo),matEdge);edges.position.copy(mesh.position);
      obstacleGroup.add(mesh,edges);
      include(o.y-o.sy/2,o.x-o.sx/2);include(o.y+o.sy/2,o.x+o.sx/2);
    }
  }
  if(goal&&typeof goal.x==='number'&&typeof goal.y==='number'){
    const ring=new THREE.Mesh(new THREE.RingGeometry(.24,.32,32),new THREE.MeshBasicMaterial({color:0x0071e3,side:THREE.DoubleSide,transparent:true,opacity:.7}));
    ring.position.set(goal.y,goal.x,Math.max(.02,goal.altitude||0));
    const stem=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(goal.y,goal.x,0),new THREE.Vector3(goal.y,goal.x,goal.altitude||2)]),new THREE.LineBasicMaterial({color:0x0071e3,transparent:true,opacity:.35}));
    obstacleGroup.add(ring,stem);
    include(goal.y,goal.x);
  }
  sceneCenter=[(minX+maxX)/2,(minY+maxY)/2];
  sceneSpan=Math.max(9,maxX-minX+3.5,maxY-minY+3.5);
  render();
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastFrame=performance.now();
(function animate(now){
  const dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;
  if(!reducedMotion&&state?.armed){quad.setRotorSpeeds([1.0,1.0,1.0,1.0],dt,false);render();}
  requestAnimationFrame(animate);
})(lastFrame);
function error(text){$('error').textContent=text;$('error').hidden=!text;}
function buttons(){const ready=access?.role!=='observe'&&alive&&state?.ready;for(const id of ['run','takeoff','goto','hold','land','stop'])$(id).disabled=!ready||(access?.preview&&id==='run'&&(state?.armed||state?.landed!==1))||(busy&&id!=='stop')||((id==='run'||id==='takeoff')&&!state?.armed&&!initialCheckPassed&&state?.preflight===false);}
function log(text){logs.push(String(text).slice(0,1500));logs=logs.slice(-100);$('logs').textContent=logs.join('\n');$('logs').scrollTop=$('logs').scrollHeight;}
function update(s){state=s;waypoint.visible=Array.isArray(s.target);if(waypoint.visible)waypoint.position.set(s.target[1],s.target[0],-s.target[2]+.1);initialCheckPassed ||= s.preflight===true||s.armed||s.mode==='LAND';drone.position.set(s.position.y,s.position.x,-s.position.z+.12);drone.rotation.set(-s.attitude[1],s.attitude[0],-s.attitude[2],'ZYX');shadow.position.set(s.position.y,s.position.x,.005);const hAlt=Math.max(0,-s.position.z);shadow.scale.setScalar(1+hAlt*.25);shadow.material.opacity=Math.max(.12,.85-hAlt*.16);$('stage').dataset.altitude=String(-s.position.z);$('stage').dataset.north=String(s.position.x);$('stage').dataset.east=String(s.position.y);$('stage').dataset.seq=String(s.seq);$('height').textContent=(-s.position.z).toFixed(2);$('speed').textContent=Math.hypot(s.velocity.x,s.velocity.y,s.velocity.z).toFixed(2);$('mode').textContent=(!s.armed&&s.landed===1)?'已降落':s.mode==='UNKNOWN'?'模式未识别':s.mode;$('status').textContent=(s.armed?'已解锁':'未解锁')+' · 北 '+s.position.x.toFixed(1)+' / 东 '+s.position.y.toFixed(1)+' m';$('connection').textContent=!s.ready?'等待飞控定位':!initialCheckPassed&&s.preflight===false?'飞控已连接 · 正在检查解锁条件':'飞控已连接';trail.push(drone.position.clone());if(trail.length>400)trail.shift();if(line){scene.remove(line);line.geometry.dispose();line.material.dispose();}line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(trail),new THREE.LineBasicMaterial({color:0x78addc}));scene.add(line);samples.push([s.sim_time??s.elapsed,-s.position.z]);samples=samples.filter(q=>q[0]>=(s.sim_time??s.elapsed)-60);plot();buttons();render();}
function plot(){const el=$('plot'),dpr=Math.min(window.devicePixelRatio||1,2),w=Math.max(240,el.clientWidth||900),h=Math.max(96,el.clientHeight||180);if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr);}const c=el.getContext('2d');c.save();c.scale(dpr,dpr);c.clearRect(0,0,w,h);c.fillStyle='#f5f5f7';c.fillRect(0,0,w,h);c.font='12px system-ui';c.fillStyle='#86868b';c.fillText('本地高度 / m',14,20);const top=Math.max(3,...samples.map(q=>Math.ceil(q[1]+.4))),bottom=Math.min(0,...samples.map(q=>Math.floor(q[1]))),last=samples.at(-1)?.[0]||0,padT=32,padB=16,plotH=h-padT-padB;c.strokeStyle='#0071e3';c.lineWidth=2;c.beginPath();samples.forEach(([t,v],i)=>{const x=42+(t-Math.max(0,last-60))/Math.max(10,Math.min(60,last))*(w-58),y=padT+plotH-(v-bottom)/(top-bottom)*plotH;i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();c.fillStyle='#86868b';c.fillText(String(bottom),14,h-12);c.fillText(top.toFixed(0),14,padT+8);c.restore();}
async function api(path,options={}){const headers=new Headers(options.headers);headers.set('Authorization','Bearer '+access.token);const r=await fetch(path,{...options,headers}),b=await r.json();if(!r.ok)throw Error(b.detail||'操作失败');return b;}
function connect(){const protocol=location.protocol==='https:'?'wss:':'ws:';ws=new WebSocket(protocol+'//'+location.host+(access.preview?'/ws/preview/labs/':'/ws/flight/labs/')+access.lab_id);ws.onopen=()=>ws.send(JSON.stringify({token:access.token}));ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='state'){alive=true;retry=0;update(m);if(!notified){notified=true;parent.postMessage({type:'lesson.connected'},location.origin);}}else if(m.type==='job'){busy=m.status==='running';buttons();$('job').textContent=m.message;log(m.message);if(m.status==='failed')error(m.message);}else if(m.type==='command'){if(m.message){$('job').textContent=m.message;log(m.message);}if(m.status==='failed')error(m.message);}else if(m.type==='log')log(m.text);else if(m.type==='error'){error(m.text);log(m.text);}};ws.onclose=()=>{alive=false;buttons();$('connection').textContent='连接中断 · 正在保持位置';if(!disposed&&retry++<4)reconnectTimer=setTimeout(connect,1500);};}
function command(action,payload={}){error('');if(!alive)throw Error('请等待飞控连接');ws.send(JSON.stringify({action,payload,request_id:crypto.randomUUID()}));$('job').textContent='命令已发送，等待飞控完成';}
const guard=fn=>()=>Promise.resolve().then(fn).catch(e=>error(e.message));$('takeoff').onclick=guard(()=>command('takeoff',{altitude:Number($('altitude').value)}));$('land').onclick=guard(()=>command('land'));$('hold').onclick=guard(()=>command('hold'));$('goto').onclick=guard(()=>command('goto',{x:Number($('north').value),y:Number($('east').value),altitude:Number($('altitude').value)}));$('stop').onclick=guard(()=>command('stop'));
$('run').onclick=guard(async()=>{error('');busy=true;buttons();$('job').textContent='任务已发送，最长 90 秒';try{const value=$('preset').value;const path=access.preview?'/api/preview/labs/'+access.lab_id+'/run':'/api/flight/labs/'+access.lab_id+'/code';await api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(access.preview?{preset:/^[23]$/.test(value)?Number(value):value}:access.v2&&project?{project:{...project,files:{...project.files,[project.entry]:$('code').value}}}:{code:$('code').value})});}catch(e){busy=false;buttons();$('job').textContent='任务未发送';throw e;}});$('submit').onclick=()=>parent.postMessage({type:access?.v2?'lesson.submit-run':'lesson.hand-in',code:$('code').value},location.origin);$('code').oninput=()=>parent.postMessage({type:'lesson.code',code:$('code').value},location.origin);
async function removeLab(lab,keepalive=false){const response=await fetch('/api/flight/labs/'+lab.lab_id,{method:'DELETE',headers:{Authorization:'Bearer '+lab.token},keepalive});if(!response.ok&&response.status!==404)throw Error('实验回收尚未确认，请重试');}
let previousSource;
function loadSource(source){$('code').value=source;$('code').dispatchEvent(new Event('input'));}
$('load-starter').onclick=()=>{if($('code').value===access?.code)return;previousSource=$('code').value;loadSource(access.code);$('undo-starter').hidden=false;};
$('undo-starter').onclick=()=>{if(previousSource===undefined)return;loadSource(previousSource);previousSource=undefined;$('undo-starter').hidden=true;};
function enter(m){access=m.access;renderObstacles(access.obstacles,access.goal);
if(access.v2&&access.role!=='observe'){
  document.body.classList.add('v2-flight');
  $('target-legend').hidden=false;
  project=access.project||{entry:'main.py',files:{'main.py':m.code||access.code||''}};
  $('flight-project').hidden=false;$('flight-resource').hidden=!access.environment_id;
  $('flight-project').onclick=()=>{project.files[project.entry]=$('code').value;
    if(standalone)editProject(project,value=>{project=value;$('code').value=project.files[project.entry];});
    else parent.postMessage({type:'lesson.edit-project',project},location.origin);
  };
  $('flight-resource').onclick=guard(async()=>{const response=await fetch('/api/v2/environments/'+access.environment_id);if(!response.ok)throw Error('无法读取环境资源');describeEnvironment(await response.json());});
}
if(access.preview){$('preset-picker').hidden=false;const items=access.preview_lab==='px4-hover-lab'?[[2,'2 米悬停'],[3,'3 米悬停']]:[['square','方形航线'],['triangle','三角形航线']];for(const [value,label] of items)$('preset').add(new Option(label,String(value)));$('run').textContent='运行任务';$('stop').hidden=true;$('code').closest('section').querySelectorAll('details, textarea, label[for=code]').forEach(e=>e.hidden=true);}if(access.role==='observe'){document.querySelector('.code').hidden=true;document.body.classList.add('observing');}$('title').textContent=access.environment_name||'PX4 实验室';$('code').value=m.code??access.code??'';$('starter').hidden=standalone||access.role==='observe'||!access.code;$('starter-code').textContent=standalone?'':access.code||'';$('altitude').max=String(access.limits?.max_altitude||5);$('submit').hidden=!!access.v2||access.role==='observe'||!m.allowSubmit||access.user_role!=='student';connect();}
addEventListener('message',e=>{if(standalone||e.origin!==location.origin||e.source!==parent)return;const m=e.data;if(m?.type==='lesson.enter'&&!access){enter(m);}else if(m?.type==='lesson.project-saved'&&access?.v2&&access.role!=='observe'){project=m.project;$('code').value=project.files[project.entry];}else if(m?.type==='lesson.handed-in'){if(m.ok){$('submit').textContent='更新交回结果';$('job').textContent='已交给老师';}else error(m.message);}else if(m?.type==='lesson.dispose'){disposed=true;clearTimeout(reconnectTimer);ws?.close();}});
if(standalone){
 let starting=null,leaving=false;
 $('begin').hidden=false;$('exit').hidden=false;$('connection').textContent='尚未开始';
 $('code').value='def mission(drone):\n    drone.takeoff(2)\n    drone.hold(3)\n    drone.land()\n';
 $('exit').onclick=e=>{e.preventDefault();if(leaving)return;leaving=true;guard(async()=>{
  try{await starting?.catch(()=>{});if(access&&access.role!=='observe')await removeLab(access);access=null;location.href='/home';}
  catch(e){leaving=false;$('begin').disabled=false;throw e;}
 })();};
 $('begin').onclick=()=>{
  if(starting||leaving)return;
  $('begin').disabled=true;$('connection').textContent='正在准备实验';
  starting=(async()=>{
   const me=await fetch('/api/auth/me').then(r=>r.json());if(leaving)return;
   if(!me.user){location.href='/home?'+new URLSearchParams({return:location.pathname+location.search});return;}
   const registry=await fetch('/api/environments').then(r=>r.json()),env=registry.items.find(e=>e.runtime==='flight');
   if(leaving)return;
   if(!env)throw Error('这个实验环境尚未就绪');
   const response=await fetch('/api/flight/labs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({environment_id:env.id})}),lab=await response.json();
   if(!response.ok)throw Error(lab.detail||'实验室未能启动');
   access=lab;if(leaving)return;
   enter({access,code:$('code').value,allowSubmit:false});$('begin').hidden=true;
  })().catch(e=>{if(!leaving){error(e.message);$('connection').textContent='尚未开始';}}).finally(()=>{starting=null;$('begin').disabled=leaving;});
 };
}
setInterval(()=>{if(ws?.readyState===1)ws.send(JSON.stringify({type:'ping'}));},15000);addEventListener('pagehide',()=>{if(standalone&&access&&access.role!=='observe')void removeLab(access,true).catch(()=>{});disposed=true;clearTimeout(reconnectTimer);ws?.close();});parent.postMessage({type:'lesson.ready'},location.origin);render();
