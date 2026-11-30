import {SessionClient,runPhysicsBatch} from './client.mjs';
import {PhysicsView} from './three-view.mjs';
import {DEFAULTS,PLANNERS,LOCALS,copy,normalizeConfig,validateMap,VERSION,clamp,dist} from './core.mjs';
import {scene,SCENES} from './scenes.mjs';
import {ALGORITHMS,PARAMETERS,PARAMS_BY_ALGORITHM,ROUTE,ROADMAP} from './content.mjs';
import {renderWorld,renderDiagnostic} from './render.mjs';
const $=id=>document.getElementById(id),el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
const query=new URLSearchParams(location.search),embedded=query.get('embed')==='1';if(embedded)document.body.classList.add('embedded');
let config={mode:'local',algorithm:'vff',local:'tracker',map:scene('open'),seed:42,params:{...DEFAULTS}},state,worker,batchWorker,running=false,pending=false,done=false,timer=0,tool='move',drag=null,records=[],savedMaps=[];
let live=null,engine='teaching',resetVersion=0,resetQueue=Promise.resolve(),batchAbort=null,physicalView=null,changing=false;
const sessionKey=embedded?'simlab.planning.lesson.'+(query.get('scope')||'lesson'):'simlab.planning.session.v2';
let lessonSubmit=null,lessonReady=false,lessonConnecting=embedded;

const STATUS={ready:'准备就绪',running:'运行中',found:'找到路径',arrived:'到达目标',no_path:'未找到通路',budget:'规划预算耗尽',stuck:'停滞',timeout:'执行超时',invalid:'配置冲突',collision:'发生碰撞',error:'运行失败',cancelled:'已停止'};
const roleText={local:'局部避障',path:'几何路径规划',navigation:'完整导航'};
const labels={force:'局部栅格与力向量',histogram:'障碍方向直方图',window:'可达速度与制动筛选',search:'开放集与搜索代价',tree:'采样树与路径代价',tracker:'统一路径跟踪'};
let noticeTimer;
function notice(text,error=false){clearTimeout(noticeTimer);$('notice').hidden=!text;$('notice').textContent=text;$('notice').dataset.error=error;noticeTimer=setTimeout(()=>$('notice').hidden=true,error?9000:3200);}
function guarded(fn){return e=>Promise.resolve().then(()=>fn(e)).catch(e=>notice(e.message||String(e),true));}
function download(name,content,type='application/json'){const a=el('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function storageRead(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{notice('浏览器存储空间不足，请导出保存。',true);}}
records=storageRead('simlab.planning.records.v1',[]);if(!Array.isArray(records))records=[];
savedMaps=storageRead('simlab.planning.maps.v1',[]);if(!Array.isArray(savedMaps))savedMaps=[];
function tab(name){if(name!=='lab')pause();document.querySelectorAll('.tab-panel').forEach(p=>p.hidden=p.id!==name);document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));if(name==='compare')compareConditions();window.scrollTo({top:0});}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function algorithmOptions(){const sel=$('algorithm');sel.replaceChildren();for(const id of config.mode==='local'?LOCALS:PLANNERS){const o=el('option',ALGORITHMS[id].name);o.value=id;sel.append(o);}if(!(config.mode==='local'?LOCALS:PLANNERS).includes(config.algorithm))config.algorithm=config.mode==='local'?'vff':'astar';sel.value=config.algorithm;}
function parameters(){
 const keys=[...new Set(['radius',...(config.mode!=='path'?['maxSpeed','accel','maxSteps']:[]),...(config.mode!=='local'?['budget']:[]),...PARAMS_BY_ALGORITHM[config.algorithm],...(config.mode==='navigation'?(PARAMS_BY_ALGORITHM[config.local]||[]):[])])];$('parameter-fields').replaceChildren();
 for(const k of keys){const [name,unit,min,max,step,hint]=PARAMETERS[k],label=el('label',name),out=el('output',String(config.params[k])+(unit?' '+unit:'')),input=el('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=config.params[k];input.setAttribute('aria-label',name);input.oninput=()=>out.textContent=input.value+(unit?' '+unit:'');input.onchange=guarded(()=>{config.params[k]=Number(input.value);reset();});label.append(out,input,el('span',hint,'parameter-hint'));$('parameter-fields').append(label);}
}
function coordinates(){const root=$('coordinates');root.replaceChildren();for(const k of ['start','goal'])for(const axis of ['x','y']){const label=el('label',(k==='start'?'起点':'终点')+' '+axis+' / m'),input=el('input');input.type='number';input.step='.1';input.min=0;input.max=axis==='x'?config.map.width:config.map.height;input.value=config.map[k][axis].toFixed(1);input.setAttribute('aria-label',label.textContent);input.onchange=guarded(()=>{const old=config.map[k][axis];config.map[k][axis]=Number(input.value);try{validateMap(config.map);customMap();reset();}catch(e){config.map[k][axis]=old;throw e;}});label.append(input);root.append(label);}}
function chrome(){
 $('mode').value=config.mode;algorithmOptions();$('scene').value=config.map.id||'custom';$('seed').value=config.seed;$('local').value=config.local;$('local-label').hidden=config.mode!=='navigation';
 const a=ALGORITHMS[config.algorithm];$('experiment-title').textContent=a.name+' · '+config.map.name;$('role-label').textContent=roleText[config.mode];$('algorithm-summary').textContent=a.summary;
 const detail=$('algorithm-detail');detail.replaceChildren(el('p',a.io),el('code',a.formula),el('p',a.limits));const link=el('a','原论文 / 作者来源 ↗');link.href=a.source;link.target='_blank';link.rel='noopener noreferrer';detail.append(link);parameters();coordinates();
}
function draft(){return {config:copy(config),phase:'initial',status:'ready',path:[],trail:[],robot:{...config.map.start,theta:Math.atan2(config.map.goal.y-config.map.start.y,config.map.goal.x-config.map.start.x),v:0,w:0},metrics:{}};}
function reset(){
  const version=++resetVersion;pause(false);let checked;
  try{checked=normalizeConfig(config);}catch(e){if(state?.config)config=copy(state.config);chrome();notice(e.message,true);return Promise.resolve();}
  config=checked;pending=true;changing=true;chrome();
  resetQueue=resetQueue.catch(()=>{}).then(async()=>{if(live){await live.close();live=null;sessionStorage.removeItem(sessionKey);}worker?.terminate();worker=null;if(version!==resetVersion)return;done=false;state=draft();pending=false;changing=false;if(physicalView){physicalView.dispose();physicalView=null;}
    if(engine==='teaching'){worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});pending=true;worker.onmessage=({data:d})=>{pending=false;if(d.error){pause();notice(d.error,true);return;}state=d.state;done=!!d.done;draw();buttons();if(done)pause(false);else if(running)schedule();};worker.onerror=e=>{pending=false;pause(false);notice(e.message,true);};worker.postMessage({action:'init',config});}
    draw();buttons();
  }).catch(e=>{changing=false;pending=false;notice(e.message,true);buttons();});return resetQueue;
}
function buttons(){const planned=state?.phase==='planned';$('run').textContent=running?'暂停':planned?'执行路径':done?'已结束':'开始';$('run').disabled=changing||(embedded&&lessonConnecting)||(!running&&pending&&!live?.frame)||done&&!planned;$('step').disabled=changing||(embedded&&lessonConnecting)||pending||done;$('reset').disabled=changing;}
function pause(send=true){running=false;clearTimeout(timer);if(send&&live)live.pause().catch(e=>notice(e.message,true));buttons();if(state&&!done&&state.phase!=='initial')$('status').textContent='已暂停';}
async function ensureLive(info=null){
  if(live?.frame)return live;const version=resetVersion;
  const c=new SessionClient({onModel:model=>{$('speed').closest('label').hidden=!!model.server_playback;if(!physicalView)physicalView=new PhysicsView($('three-stage'));physicalView.build(model);},onFrame:f=>{lessonConnecting=false;if(version!==resetVersion)return;state=f;done=['done','planned'].includes(f.phase);draw();buttons();if(done)pause(false);},onConnection:online=>{if(version!==resetVersion)return;if(!online){running=false;clearTimeout(timer);buttons();}},onError:e=>{pause(false);notice(e.message,true);}});live=c;
  try{if(info)await c.connect(info);else await c.create(config);if(version!==resetVersion){await c.close();throw Error('实验配置已变化');}sessionStorage.setItem(sessionKey,JSON.stringify({access:c.info,config:copy(config)}));if(embedded){parent.postMessage({type:'navigation.allocated',access:c.info},location.origin);parent.postMessage({type:'lesson.connected'},location.origin);}return c;}
  catch(e){if(live===c)live=null;throw e;}
}
async function advance(count=1){if(pending||done)return;pending=true;try{if(engine==='mujoco'){const c=await ensureLive();await c.tick(state.phase==='planning'?count:1);}else worker?.postMessage({action:'advance',count});}catch(e){pause(false);notice(e.message,true);}finally{if(engine==='mujoco'){pending=false;buttons();if(running&&!done)schedule();}}}
function schedule(){clearTimeout(timer);timer=setTimeout(()=>{if(running)advance(Number($('speed').value));},engine==='mujoco'?100:45);}
$('run').onclick=guarded(async()=>{if(running){pause();return;}if(pending)return;await resetQueue;if(engine==='mujoco'){pending=true;buttons();$('status').textContent='连接仿真中…';try{const c=await ensureLive();await c.resume();done=['done','planned'].includes(c.frame?.phase);}finally{pending=false;}}if(done)return;running=true;buttons();if(engine!=='mujoco'||!live?.model.server_playback)advance(Number($('speed').value));});
$('step').onclick=()=>{pause();advance(1);};
$('reset').onclick=guarded(async()=>{pause(false);if(engine==='mujoco'&&live){pending=true;try{await live.reset();done=false;buttons();}finally{pending=false;}}else await reset();});
$('engine').onchange=guarded(async()=>{engine=$('engine').value;await reset();setView(engine==='teaching'?'2d':currentView);});
$('mode').onchange=guarded(()=>{config.mode=$('mode').value;algorithmOptions();reset();});$('algorithm').onchange=guarded(()=>{config.algorithm=$('algorithm').value;reset();});$('local').onchange=guarded(()=>{config.local=$('local').value;reset();});
for(const [id,s] of Object.entries(SCENES)){const o=el('option',s.name);o.value=id;$('scene').append(o);}
{const customOption=el('option','自定义地图');customOption.value='custom';customOption.disabled=true;$('scene').append(customOption);}
$('scene').onchange=guarded(()=>{config.map=scene($('scene').value,config.seed);reset();});$('seed').onchange=guarded(()=>{config.seed=Number($('seed').value);if(config.map.id==='random')config.map=scene('random',config.seed);reset();});
for(const [button,key] of [['easy','good'],['hard','hard']])$(button).onclick=guarded(()=>{config.map=scene(ALGORITHMS[config.algorithm][key],config.seed);reset();});
for(const name of ['show-grid','show-internals','show-inflation'])$(name).onchange=draw;
function draw(){if(!state)return;const physics=!!state.physics;if(physics){physicalView?.update(state);$('world').dataset.tick=String(state.tick_id);$('world').dataset.epoch=String(state.epoch);$('world').dataset.x=String(state.robot.x);$('world').dataset.y=String(state.robot.y);}$('execution-source').textContent=physics?'MuJoCo · 同一实验':engine==='mujoco'?'MuJoCo · 准备就绪':'二维教学模型';const flags={grid:$('show-grid').checked,internals:$('show-internals').checked,inflation:$('show-inflation').checked,drag:drag?.kind==='add'?drag:null};renderWorld($('world'),state,flags);renderDiagnostic($('diagnostic'),state);
 $('status').textContent=(!done&&!running&&state.phase!=='initial'?'已暂停 · 可继续或单步':state.phase==='planning'?'正在规划':STATUS[state.status]||'运行中')+(state.reason?' · '+state.reason:'');
 const m=state.metrics,n=v=>Number.isFinite(v)?v.toFixed(2):'—';$('metrics').replaceChildren();for(const [label,value,unit] of [['规划路径',config.mode==='local'?'—':n(m.pathLength),'m'],['执行路程',config.mode==='path'&&!state.physics?.sim_time?'—':n(m.executionLength),'m'],['仿真时间',config.mode==='path'&&!state.physics?.sim_time?'—':n(m.simulationTime),'s'],[config.mode==='path'&&!state.physics?.sim_time?'路径净空':'最小净空',n(config.mode==='path'&&!state.physics?.sim_time?(m.geometricClearance??m.minClearance):m.minClearance),'m'],['算法计算',n((m.planningComputeMs||0)+(m.controlComputeMs||0)),'ms']]){const card=el('div','','metric');card.append(el('span',label),el('strong',value),el('small',' '+unit));$('metrics').append(card);}
 const t=state.trace;$('trace-title').textContent=t?labels[t.kind]:'看见算法为什么这样做';let text=ALGORITHMS[config.algorithm].why,caption='';
 if(t?.kind==='force'){text=`当前局部单元 ${t.cells?.length||0} 个。蓝色吸引力、红色排斥力、绿色合力；箭头为显示截幅，数值图保留真实大小。`;caption='力为教学控制量，不以牛顿标定。合力决定期望方向，经统一速度适配器执行。';}
 if(t?.kind==='histogram'){text=`禁止 ${t.blocked.filter(Boolean).length} / 72 个扇区；自由候选 ${t.candidates.length} 个；${t.selected===undefined?'无候选方向':`选择 ${(t.selected*180/Math.PI).toFixed(1)}°`}。`;caption='横轴：世界方向 0–360°（0° 向右）。红柱：超过阈值；虚线：阈值；绿线：最终选择。';}
 if(t?.kind==='window'){const safe=t.candidates.filter(x=>x.safe).length,brake=t.candidates.filter(x=>x.reason==='braking').length;text=`候选 ${t.candidates.length}，通过 ${safe}，制动尾段拒绝 ${brake}；${t.chosen?`选中 v=${t.chosen.v.toFixed(2)} m/s，ω=${t.chosen.w.toFixed(2)} rad/s`:'无可执行候选'}。`;caption='速度平面：横轴 v，纵轴 ω；蓝点通过，红点碰撞/制动拒绝，绿点最终选择。地图上显示预测及制动尾段。';}
 if(t?.kind==='search'){text=`扩展 ${t.expanded} 次；浅蓝是待扩展节点，灰蓝是已扩展节点，橙点为当前节点。`;caption='启发权重 >1 时不承诺最优；找到的是栅格图上的路径。';}
 if(t?.kind==='tree'){text=`采样 ${m.samples||0} 次，节点 ${t.nodes.length}，重连 ${m.rewires||0} 次。${t.rejected?'这次扩展因碰撞被拒绝。':''}`;caption=config.algorithm==='rrtstar'?'代价曲线只记录真实改进。找到路径后继续运行至预算；当前最好不等于全局最优。':'随机样本（橙）、最近节点（蓝圈）、扩展线和真实树边。';}
 if(t?.kind==='tracker'){text='规划器已给出几何路径；统一跟踪器根据实际位置生成速度与角速度。';caption='相同跟踪器、尺寸、速度和加速度上限，可比较不同规划器的最终执行效果。';}
 if(t?.safetyStop)text+=' 扫掠检测请求制动，实际运动见 MuJoCo 状态。';$('trace-explanation').textContent=text;$('diagnostic-caption').textContent=caption;
}
// Map editor uses world coordinates and changes the next run's actual geometry.
const canvas=$('world');
function mapPoint(e){const b=canvas.getBoundingClientRect(),scale=Math.min(b.width/config.map.width,b.height/config.map.height),ox=(b.width-config.map.width*scale)/2,oy=(b.height-config.map.height*scale)/2;return{x:clamp((e.clientX-b.left-ox)/scale,0,config.map.width),y:clamp(config.map.height-(e.clientY-b.top-oy)/scale,0,config.map.height)};}
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{tool=b.dataset.tool;document.querySelectorAll('[data-tool]').forEach(x=>x.classList.toggle('active',x===b));});
canvas.onpointerdown=e=>{if(e.button!==0)return;pause();const q=mapPoint(e);if(tool==='delete'){const i=config.map.obstacles.findIndex(o=>q.x>=o.x&&q.x<=o.x+o.w&&q.y>=o.y&&q.y<=o.y+o.h);if(i>=0){config.map.obstacles.splice(i,1);customMap();reset();}return;}if(tool==='move'){const key=dist(q,config.map.start)<.7?'start':dist(q,config.map.goal)<.7?'goal':null;if(!key){notice('拖动绿色起点或橙色终点。');return;}drag={kind:key,a:q,b:q,original:copy(config.map[key])};}else drag={kind:'add',a:q,b:q};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!drag)return;drag.b=mapPoint(e);if(drag.kind!=='add'){config.map[drag.kind]=drag.b;state.config.map=copy(config.map);state.robot={...state.robot,...config.map.start};}draw();};
canvas.onpointerup=guarded(e=>{if(!drag)return;const d=drag;drag=null;if(d.kind==='add'){const x=Math.min(d.a.x,d.b.x),y=Math.min(d.a.y,d.b.y),w=Math.abs(d.a.x-d.b.x),h=Math.abs(d.a.y-d.b.y);if(w>.15&&h>.15){if(config.map.obstacles.length>=120)throw Error('最多 120 个障碍');config.map.obstacles.push({x,y,w,h});}}customMap();reset();});
canvas.onpointercancel=()=>{if(drag?.original)config.map[drag.kind]=drag.original;drag=null;reset();};
function customMap(){config.map.id='custom';config.map.name='自定义地图';}
function savedMapOptions(){const select=$('saved-maps');select.replaceChildren(el('option','选择地图'));select.firstChild.value='';savedMaps.forEach((m,i)=>{const o=el('option',m.name);o.value=i;select.append(o);});}
$('save-map').onclick=guarded(()=>{const m=validateMap(config.map);m.name=`${m.name} · ${new Date().toLocaleString('zh-CN',{hour12:false})}`;savedMaps.push(m);savedMaps=savedMaps.slice(-30);store('simlab.planning.maps.v1',savedMaps);savedMapOptions();notice('地图已保存在当前浏览器。');});
$('saved-maps').onchange=guarded(()=>{if($('saved-maps').value!==''){config.map=validateMap(savedMaps[Number($('saved-maps').value)]);config.map.id='custom';reset();}});
$('export-map').onclick=()=>download('simlab-map.json',JSON.stringify({version:VERSION,map:config.map},null,2));
$('import-map').onchange=guarded(async()=>{const f=$('import-map').files[0];if(!f)return;if(f.size>100000)throw Error('地图文件最大 100 KB');const v=JSON.parse(await f.text());config.map=validateMap(v.map||v);config.map.id='custom';reset();$('import-map').value='';notice('地图已导入；保存到浏览器后可再次选择。');});
$('export-result').onclick=()=>{if(!state)return;download('simlab-experiment.json',JSON.stringify(live?.export()||{version:VERSION,engine:'teaching',completed:done,status:state.status,reason:state.reason,phase:state.phase,config,metrics:state.metrics,path:state.path,trail:state.trail},null,2));};
ROUTE.forEach((r,i)=>{const card=el('article','','route-card');card.append(el('span',String(i+1).padStart(2,'0'),'number'),el('h3',r.title),el('p',r.question),el('p',r.action),el('p',r.conclusion,'conclusion'));const b=el('button','进入实验 →');b.onclick=guarded(()=>{config={mode:r.mode||ALGORITHMS[r.algorithm].role,algorithm:r.algorithm,local:'tracker',seed:42,map:scene(r.scene),params:{...DEFAULTS}};reset();tab('lab');notice(r.question);});card.append(b);$('route').append(card);});
fetch('./library.json').then(r=>{if(!r.ok)throw Error('文献目录加载失败');return r.json();}).then(library=>{
 for(const item of ROADMAP){const article=el('article'),h=el('h3',item.name);h.append(el('span',item.status));article.append(h,el('p',item.text));const refs=el('div','','refs');for(const id of item.ids){const ref=library.find(x=>x.id===id);if(!ref)continue;const a=el('a',id);a.href=ref.url;a.title=ref.title;a.target='_blank';a.rel='noopener noreferrer';refs.append(a);}article.append(refs);$('roadmap').append(article);}
 library.forEach(r=>{const item=el('article'),a=el('a',`${r.year||''} · ${r.title}`);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';item.append(a,el('p',r.idea||''));$('library-list').append(item);});
}).catch(e=>notice(e.message,true));
function compareChoices(){const role=$('compare-role').value,box=$('compare-algorithms');box.replaceChildren();for(const id of role==='local'?LOCALS:PLANNERS){const label=el('label',ALGORITHMS[id].name),input=el('input');input.type='checkbox';input.value=id;input.checked=true;label.prepend(input);box.append(label);}$('compare-local-label').hidden=role!=='navigation';compareConditions();}
function compareConditions(){const role=$('compare-role').value;$('compare-conditions').textContent=`${$('compare-engine').value==='mujoco'?'MuJoCo 实际执行':'二维教学模型'} · 地图：${config.map.name} · ${config.map.width} × ${config.map.height} m · 半径 ${config.params.radius} m · 分辨率 ${config.params.resolution} m · 规划预算 ${config.params.budget} · 执行预算 ${config.params.maxSteps} × 0.1 s · 全图已知${role==='navigation'?' · 所有规划器使用相同执行模块':''}。`;}
$('compare-engine').onchange=compareConditions;$('compare-role').onchange=compareChoices;$('compare-local').onchange=compareConditions;
function finishBatch(){batchWorker?.terminate();batchWorker=null;batchAbort=null;$('batch-run').disabled=false;$('batch-stop').disabled=true;}
function batchStop(){if(batchAbort){$('batch-status').textContent='正在停止并回收实验…';batchAbort.abort();}else{finishBatch();$('batch-status').textContent+=' · 已停止';}}
$('batch-stop').onclick=batchStop;
$('batch-run').onclick=guarded(async()=>{
 if(batchWorker||batchAbort)return;const seeds=$('seeds').value.split(/[,，\s]+/).filter(Boolean).map(Number);if(!seeds.length||seeds.length>20||seeds.some(n=>!Number.isInteger(n)||n<0||n>4294967295))throw Error('请输入 1–20 个有效整数种子');const algs=[...$('compare-algorithms').querySelectorAll('input:checked')].map(x=>x.value);if(!algs.length)throw Error('至少选择一种算法');
 const role=$('compare-role').value,configs=[],batchId=crypto.randomUUID(),batchEngine=$('compare-engine').value;for(const seed of seeds)for(const algorithm of algs)configs.push(normalizeConfig({...copy(config),seed,algorithm,mode:role,local:$('compare-local').value}));
 pause();$('batch-run').disabled=true;$('batch-stop').disabled=false;$('batch-status').textContent=`正在计算 0 / ${configs.length}`;
 const add=(result,index,total)=>{records.push({...result,engine:batchEngine,batch_id:batchId});records=records.slice(-160);store('simlab.planning.records.v1',records);renderResults();$('batch-status').textContent=`已计算 ${index+1} / ${total}`;};
 if(batchEngine==='mujoco'){
   const abort=new AbortController();batchAbort=abort;
   try{await runPhysicsBatch(configs,{signal:abort.signal,onResult:add});$('batch-status').textContent+=abort.signal.aborted?' · 已停止，已完成结果保留':' · 已完成';}
   catch(e){notice(e.message,true);$('batch-status').textContent='回收或连接失败，请重试';}
   finally{finishBatch();}
 }else{
   batchWorker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});batchWorker.onmessage=({data:d})=>{if(d.error){finishBatch();notice(d.error,true);return;}if(d.batch)add(d.result,d.index,d.total);if(d.batchDone){finishBatch();$('batch-status').textContent+=' · 已完成';}};batchWorker.onerror=e=>{finishBatch();notice(e.message,true);};batchWorker.postMessage({action:'batch',configs});
 }
});
function renderResults(){const body=$('results');body.replaceChildren();for(const r of records.slice().reverse()){if(!r.config||!r.metrics)continue;const m=r.metrics,tr=el('tr'),fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
 const texts=[`${r.engine==='mujoco'?'MuJoCo':'二维'} · ${roleText[r.config.mode]} · ${ALGORITHMS[r.config.algorithm]?.name||r.config.algorithm}${r.config.mode==='navigation'?' + '+r.config.local:''} / ${r.config.seed} · ${r.config.map.name}`,`${STATUS[r.status]||r.status} · ${r.reason}`,r.config.mode==='local'?'—':fmt(m.pathLength),r.config.mode==='path'?'—':fmt(m.executionLength),r.config.mode==='path'?'—':fmt(m.simulationTime),fmt(r.config.mode==='path'?(m.geometricClearance??m.minClearance):m.minClearance),`${fmt(m.planningComputeMs)} / ${fmt(m.controlComputeMs)}`,`${m.expanded} / ${m.samples}`];texts.forEach((s,i)=>tr.append(el('td',s,i===1?'reason':'')));const td=el('td'),b=el('button','复现');b.onclick=guarded(()=>{config=copy(r.config);engine=r.engine==='mujoco'?'mujoco':'teaching';$('engine').value=engine;reset();tab('lab');notice('已载入该次实验的完整地图、参数和种子。');});td.append(b);tr.append(td);body.append(tr);}renderStatistics();}
function renderStatistics(){const root=$('statistics');root.replaceChildren();const latest=records.at(-1)?.batch_id;if(!latest)return;const batch=records.filter(r=>r.batch_id===latest),groups=new Map();for(const r of batch){const id=r.config.algorithm;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(r);}const median=a=>{if(!a.length)return '—';a.sort((x,y)=>x-y);return(a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2).toFixed(2);};for(const[id,rows]of groups){const valid=rows.filter(r=>!r.failure_scope),ok=valid.filter(r=>['found','arrived'].includes(r.status)),card=el('div','','stat-card');card.append(el('strong',ALGORITHMS[id].name),el('span',`成功 ${ok.length} / ${valid.length}${rows.length!==valid.length?' · 连接失败 '+(rows.length-valid.length):''}`),el('small',`成功路径中位数 ${median(ok.map(r=>r.metrics.pathLength||r.metrics.executionLength))} m · 计算中位数 ${median(valid.map(r=>(r.metrics.planningComputeMs||0)+(r.metrics.controlComputeMs||0)))} ms`));root.append(card);}}
$('export-json').onclick=()=>download('simlab-comparison.json',JSON.stringify({version:VERSION,records},null,2));
$('export-csv').onclick=()=>{const fields=['engine','batch_id','mode','algorithm','local','seed','status','reason','arrived','collided','pathLength','executionLength','simulationTime','minClearance','geometricClearance','planningComputeMs','controlComputeMs','expanded','samples','rewires','collisionChecks','safetyStops','budget','maxSteps','radius','map'];const quote=s=>'"'+String(s??'').replaceAll('"','""')+'"';const rows=records.map(r=>({...r.config,...r.metrics,...r.config.params,engine:r.engine,batch_id:r.batch_id,status:r.status,reason:r.reason,map:JSON.stringify(r.config.map)}));download('simlab-comparison.csv','\uFEFF'+[fields.map(quote).join(','),...rows.map(r=>fields.map(k=>quote(r[k])).join(','))].join('\r\n'),'text/csv;charset=utf-8');};
$('clear-results').onclick=()=>{if(batchWorker||batchAbort){notice('请先停止当前批量实验。');return;}records=[];store('simlab.planning.records.v1',records);renderResults();$('batch-status').textContent='记录已清空';};
addEventListener('pagehide',()=>{worker?.terminate();batchWorker?.terminate();});addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
try{const algorithm=query.get('algorithm'),scenario=query.get('scene');if(algorithm&&ALGORITHMS[algorithm]){config.algorithm=algorithm;config.mode=ALGORITHMS[algorithm].role;}if(query.get('mode')==='navigation'&&PLANNERS.includes(config.algorithm))config.mode='navigation';if(scenario&&SCENES[scenario])config.map=scene(scenario);if(query.has('seed'))config.seed=Number(query.get('seed'));reset();}catch(e){notice(e.message,true);}
compareChoices();savedMapOptions();renderResults();if(query.get('tab')==='learn')tab('learn');

let currentView=matchMedia('(min-width:1200px)').matches?'both':'2d';
function setView(view){currentView=engine==='teaching'?'2d':view;$('stage-views').dataset.view=currentView;$('map-stage').hidden=currentView==='3d';$('three-stage').hidden=currentView==='2d';for(const[id,name]of [['view-2d','2d'],['open-simulation','3d'],['view-both','both']]){$(id).classList.toggle('active',currentView===name);$(id).disabled=engine==='teaching'&&name!=='2d';}physicalView?.resize();}
$('view-2d').onclick=()=>setView('2d');$('open-simulation').onclick=()=>setView('3d');$('view-both').onclick=()=>setView('both');setView(currentView);
addEventListener('pagehide',()=>{running=false;live?.disconnect();worker?.terminate();batchAbort?.abort();});
if(!embedded)void resetQueue.then(async()=>{const saved=storageReadSession(sessionKey);if(saved?.access){try{config=normalizeConfig(saved.config);chrome();await ensureLive(saved.access);notice('已恢复原实验，点击开始继续。');}catch{sessionStorage.removeItem(sessionKey);notice('上次实验已结束，可重新开始。');}}});
function storageReadSession(key){try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}}

if(embedded){
 lessonSubmit=el('button','交给老师','primary');lessonSubmit.id='course-hand-in';lessonSubmit.hidden=true;$('export-result').after(lessonSubmit);$('export-result').hidden=true;$('engine').disabled=true;
 lessonSubmit.onclick=()=>{if(!live?.info){notice('请先开始或单步运行实验。',true);return;}lessonSubmit.disabled=true;parent.postMessage({type:'lesson.hand-in'},location.origin);};
 addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==parent)return;const m=event.data;
  if(m?.type==='lesson.enter'&&!lessonReady){lessonReady=true;lessonSubmit.hidden=!m.allowSubmit;void resetQueue.then(async()=>{const c=await ensureLive(m.access);config=copy(c.model.config);chrome();draw();buttons();setView('both');}).catch(e=>{notice(e.message,true);parent.postMessage({type:'lesson.error',message:e.message},location.origin);});}
  if(m?.type==='lesson.handed-in'){lessonSubmit.disabled=false;if(m.ok){lessonSubmit.textContent='更新交回结果';notice('已交给老师');}else if(m.message)notice(m.message,true);}
  if(m?.type==='lesson.dispose'){pause(false);live?.disconnect();worker?.terminate();}
 });
 void resetQueue.then(()=>parent.postMessage({type:'lesson.ready'},location.origin));
}
