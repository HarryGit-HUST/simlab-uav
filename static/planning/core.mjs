/** SIM LAB planning core v1. SI units; static known maps; no DOM or rendering dependencies. */
export const VERSION='simlab-planning-1.0';
export const TAU=Math.PI*2;
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const angle=x=>Math.atan2(Math.sin(x),Math.cos(x));
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const copy=x=>JSON.parse(JSON.stringify(x));
export function rng(seed){let a=seed>>>0;return()=>{a+=0x6D2B79F5;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
export const DEFAULTS={radius:.28,resolution:.35,maxSpeed:1.2,maxOmega:2.4,accel:1.5,angularAccel:4,dt:.1,maxSteps:900,budget:3000,attraction:1,repulsion:.13,range:3,threshold:.16,goalWeight:1,clearanceWeight:.6,speedWeight:.4,horizon:1.5,heuristic:1,stepSize:.8,goalBias:.08,neighborRadius:3.5};
export const PLANNERS=['dijkstra','astar','rrt','rrtstar'];
export const LOCALS=['apf','vff','vfh','dwa'];
function pointRect(p,o){const x=clamp(p.x,o.x,o.x+o.w),y=clamp(p.y,o.y,o.y+o.h);return Math.hypot(p.x-x,p.y-y);}
function pointSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;const t=l?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/l,0,1):0;return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function intersectsRect(a,b,o){let lo=0,hi=1;for(const [key,size] of [['x','w'],['y','h']]){const d=b[key]-a[key];if(Math.abs(d)<1e-12){if(a[key]<o[key]||a[key]>o[key]+o[size])return false;}else{let u=(o[key]-a[key])/d,v=(o[key]+o[size]-a[key])/d;if(u>v)[u,v]=[v,u];lo=Math.max(lo,u);hi=Math.min(hi,v);if(lo>hi)return false;}}return true;}
export function segmentRectDistance(a,b,o){if(intersectsRect(a,b,o))return 0;return Math.min(pointRect(a,o),pointRect(b,o),...[[o.x,o.y],[o.x+o.w,o.y],[o.x,o.y+o.h],[o.x+o.w,o.y+o.h]].map(([x,y])=>pointSegment({x,y},a,b)));}
export class World{
 constructor(map,radius){this.map=map;this.radius=radius;this.checks=0;}
 clearance(p){const m=this.map;return Math.min(p.x,p.y,m.width-p.x,m.height-p.y,...m.obstacles.map(o=>pointRect(p,o)))-this.radius;}
 segmentClearance(a,b,extra=0){const m=this.map;return Math.min(a.x,b.x,a.y,b.y,m.width-a.x,m.width-b.x,m.height-a.y,m.height-b.y,...m.obstacles.map(o=>segmentRectDistance(a,b,o)))-this.radius-extra;}
 free(p){this.checks++;return this.clearance(p)>1e-8;}
 edge(a,b,extra=0){this.checks++;return this.segmentClearance(a,b,extra)>1e-8;}
}
export function validateMap(raw){
 if(!raw||typeof raw!=='object')throw Error('地图格式无效');const m=copy(raw);
 for(const k of ['width','height'])if(!Number.isFinite(m[k])||m[k]<4||m[k]>40)throw Error('地图边长应为 4–40 m');
 for(const k of ['start','goal'])if(!m[k]||!Number.isFinite(m[k].x)||!Number.isFinite(m[k].y)||m[k].x<0||m[k].x>m.width||m[k].y<0||m[k].y>m.height)throw Error('起终点超出地图');
 if(!Array.isArray(m.obstacles)||m.obstacles.length>120)throw Error('最多 120 个矩形障碍');
 for(const o of m.obstacles)if(!['x','y','w','h'].every(k=>Number.isFinite(o[k]))||o.w<=0||o.h<=0||o.x<0||o.y<0||o.x+o.w>m.width||o.y+o.h>m.height)throw Error('障碍尺寸或位置无效');
 m.name=typeof m.name==='string'?m.name.slice(0,100):'自定义地图';return m;
}
export function normalizeConfig(raw){
 const c=copy(raw),p={...DEFAULTS,...c.params};c.map=validateMap(c.map);c.seed=Number(c.seed??42);
 if(!Number.isInteger(c.seed)||c.seed<0||c.seed>4294967295)throw Error('随机种子应为 0–4294967295 的整数');
 const bounds={radius:[.05,1],resolution:[.2,.8],maxSpeed:[.1,2],maxOmega:[.3,4],accel:[.3,3],angularAccel:[1,8],dt:[.1,.1],maxSteps:[10,2400],budget:[10,10000],attraction:[.1,4],repulsion:[.01,2],range:[1,5],threshold:[.01,1],goalWeight:[.1,4],clearanceWeight:[0,4],speedWeight:[0,4],horizon:[.5,3],heuristic:[0,2.5],stepSize:[.2,2],goalBias:[0,.4],neighborRadius:[1,7]};
 for(const [k,[lo,hi]] of Object.entries(bounds))if(!Number.isFinite(p[k])||p[k]<lo||p[k]>hi)throw Error('参数越界：'+k);
 for(const k of ['maxSteps','budget'])if(!Number.isInteger(p[k]))throw Error('预算必须为整数');
 c.mode=c.mode|| (PLANNERS.includes(c.algorithm)?'path':'local');
 if(!['path','local','navigation'].includes(c.mode))throw Error('实验类型无效');
 if(!(c.mode==='local'?LOCALS:PLANNERS).includes(c.algorithm))throw Error('该实验类型不支持此算法');
 c.local=c.local||'tracker';if(!['tracker',...LOCALS].includes(c.local))throw Error('局部控制器无效');
 c.params=p;return c;
}
export function grid(map,res){const cells=[],nx=Math.ceil(map.width/res),ny=Math.ceil(map.height/res);for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const p={x:(x+.5)*res,y:(y+.5)*res};if(map.obstacles.some(o=>p.x>=o.x&&p.x<=o.x+o.w&&p.y>=o.y&&p.y<=o.y+o.h))cells.push({...p,certainty:1});}return cells;}
function result(status,reason,path=[],extra={}){return{status,reason,path,...extra};}
export function* searchGrid(world,c){
 const p=c.params,res=p.resolution,nx=Math.floor(c.map.width/res),ny=Math.floor(c.map.height/res),n=nx*ny;
 const pts=Array.from({length:n},(_,i)=>({x:(i%nx+.5)*res,y:(Math.floor(i/nx)+.5)*res}));
 const free=pts.map(x=>world.free(x));
 const nearest=q=>{let best=-1,d=Infinity;for(let i=0;i<n;i++){const v=dist(pts[i],q);if(free[i]&&v<d&&v<res*2.5&&world.edge(q,pts[i])){best=i;d=v;}}return best;};
 const start=nearest(c.map.start),goal=nearest(c.map.goal);if(start<0||goal<0)return result('no_path','当前栅格分辨率下起终点无法接入');
 const g=new Float64Array(n).fill(Infinity),parent=new Int32Array(n).fill(-1),closed=new Set(),open=new Set([start]);g[start]=0;
 const h=i=>dist(pts[i],pts[goal])*(c.algorithm==='dijkstra'?0:p.heuristic);
 let expanded=0;
 while(open.size){
  if(expanded>=p.budget)return result('budget','搜索扩展预算耗尽');
  let current=-1,best=Infinity;for(const i of open){const f=g[i]+h(i);if(f<best){best=f;current=i;}}
  open.delete(current);closed.add(current);expanded++;
  if(current===goal){const path=[];for(let i=current;i!==-1;i=parent[i])path.push(pts[i]);path.reverse();path.unshift(c.map.start);path.push(c.map.goal);return result('found','找到栅格路径',path,{expanded,cost:g[goal],gridResolution:res});}
  const x=current%nx,y=Math.floor(current/nx);
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
   const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=nx||yy>=ny)continue;const j=yy*nx+xx;
   if(!free[j]||!world.edge(pts[current],pts[j]))continue;
   const cost=g[current]+dist(pts[current],pts[j]);if(cost+1e-9<g[j]){g[j]=cost;parent[j]=current;closed.delete(j);open.add(j);}
  }
  yield{kind:'search',open:[...open].map(i=>pts[i]),closed:[...closed].map(i=>pts[i]),current:pts[current],f:g[current]+h(current),g:g[current],h:h(current),expanded};
 }
 return result('no_path','已穷尽当前栅格的可达节点；该分辨率下无通路',[],{expanded});
}
export function* searchTree(world,c){
 const p=c.params,random=rng(c.seed),nodes=[{...c.map.start,parent:-1,cost:0}],star=c.algorithm==='rrtstar',connections=[],history=[];
 let bestPath=[],bestCost=Infinity,rewires=0;
 const pathOf=i=>{const a=[c.map.goal];let guard=0;while(i!==-1&&guard++<=nodes.length){a.push({x:nodes[i].x,y:nodes[i].y});i=nodes[i].parent;}return a.reverse();};
 for(let iter=0;iter<p.budget;iter++){
  const sample=random()<p.goalBias?{...c.map.goal}:{x:p.radius+random()*(c.map.width-2*p.radius),y:p.radius+random()*(c.map.height-2*p.radius)};
  let near=0;for(let i=1;i<nodes.length;i++)if(dist(nodes[i],sample)<dist(nodes[near],sample))near=i;
  const d=dist(nodes[near],sample),t=Math.min(1,p.stepSize/Math.max(d,1e-12)),next={x:nodes[near].x+t*(sample.x-nodes[near].x),y:nodes[near].y+t*(sample.y-nodes[near].y)};
  const trace={kind:'tree',nodes,sample,nearest:near,proposal:next,rejected:false,neighbors:[],rewired:[],iteration:iter+1,rewires,history};
  if(d<1e-9||!world.edge(nodes[near],next)){trace.rejected=true;yield trace;continue;}
  const radius=Math.min(p.neighborRadius,7*Math.sqrt(Math.log(nodes.length+1)/(nodes.length+1)));
  const neighbors=star?nodes.map((q,i)=>dist(q,next)<=radius?i:-1).filter(i=>i>=0):[];
  let parent=near,cost=nodes[near].cost+dist(nodes[near],next);
  for(const i of neighbors){const val=nodes[i].cost+dist(nodes[i],next);if(val+1e-9<cost&&world.edge(nodes[i],next)){parent=i;cost=val;}}
  const ni=nodes.length;nodes.push({...next,parent,cost});trace.neighbors=neighbors;trace.added=ni;trace.parent=parent;trace.radius=radius;
  const ancestors=new Set();for(let a=parent;a>=0;a=nodes[a].parent)ancestors.add(a);
  for(const i of neighbors){if(i===0||ancestors.has(i))continue;const val=cost+dist(next,nodes[i]);if(val+1e-9<nodes[i].cost&&world.edge(next,nodes[i])){
    const delta=val-nodes[i].cost;nodes[i].parent=ni;nodes[i].cost=val;const queue=[i];for(let k=0;k<queue.length;k++)for(let j=1;j<nodes.length;j++)if(nodes[j].parent===queue[k]){nodes[j].cost+=delta;queue.push(j);}trace.rewired.push(i);rewires++;
  }}
  if(dist(next,c.map.goal)<=p.stepSize&&world.edge(next,c.map.goal))connections.push(ni);
  let bp=-1,bc=Infinity;for(const i of connections){const cost=nodes[i].cost+dist(nodes[i],c.map.goal);if(cost<bc){bc=cost;bp=i;}}
  if(bp>=0){bestPath=pathOf(bp);if(bc+1e-8<bestCost){bestCost=bc;history.push({iteration:iter+1,cost:bc});}trace.path=bestPath;trace.cost=bestCost;if(!star)return result('found','找到首条可行路径',bestPath,{samples:iter+1,rewires:0,cost:bestCost,nodes});}
  trace.rewires=rewires;yield trace;
 }
 return bestPath.length?result('found','预算内的当前最好路径；未证明全局最优',bestPath,{samples:p.budget,rewires,cost:bestCost,nodes,history}):result('budget','采样预算耗尽，未找到路径；不能据此证明不可达',[],{samples:p.budget,rewires,nodes});
}
export function integrate(s,v,w,dt){const theta=s.theta+w*dt;return Math.abs(w)<1e-9?{x:s.x+v*Math.cos(s.theta)*dt,y:s.y+v*Math.sin(s.theta)*dt,theta}:{x:s.x+v/w*(Math.sin(theta)-Math.sin(s.theta)),y:s.y-v/w*(Math.cos(theta)-Math.cos(s.theta)),theta:angle(theta)};}
function reach(s,v,w,p){return{v:clamp(v,Math.max(0,s.v-p.accel*p.dt),Math.min(p.maxSpeed,s.v+p.accel*p.dt)),w:clamp(w,s.w-p.angularAccel*p.dt,s.w+p.angularAccel*p.dt)};}
export function steer(s,desired,p,speed=p.maxSpeed){const e=angle(desired-s.theta);return reach(s,speed*Math.max(0,Math.cos(e))**2,clamp(e*3,-p.maxOmega,p.maxOmega),p);}
export function forceField(s,target,c,cells,apf=false){
 const p=c.params,d=dist(s,target),at={x:p.attraction*(target.x-s.x)/Math.max(d,1e-9),y:p.attraction*(target.y-s.y)/Math.max(d,1e-9)},rep={x:0,y:0};let local=[];
 if(apf){for(const o of c.map.obstacles){const q={x:clamp(s.x,o.x,o.x+o.w),y:clamp(s.y,o.y,o.y+o.h)},r=dist(s,q)-p.radius;if(r<p.range&&r>0){const f=p.repulsion*(1/r-1/p.range)/(r*r);rep.x+=f*(s.x-q.x)/Math.max(dist(s,q),1e-8);rep.y+=f*(s.y-q.y)/Math.max(dist(s,q),1e-8);}}}
 else{local=cells.filter(q=>Math.abs(q.x-s.x)<=p.range&&Math.abs(q.y-s.y)<=p.range);for(const q of local){const r=dist(s,q),f=p.repulsion*q.certainty/Math.max(r*r,.01);rep.x+=f*(s.x-q.x)/Math.max(r,1e-8);rep.y+=f*(s.y-q.y)/Math.max(r,1e-8);}}
 const sum={x:at.x+rep.x,y:at.y+rep.y},length=Math.hypot(sum.x,sum.y);return{...steer(s,Math.atan2(sum.y,sum.x),p,p.maxSpeed*Math.min(1,length)),kind:'force',attraction:at,repulsion:rep,resultant:sum,cells:local};
}
export function histogram(s,target,c,cells,previous=s.theta){
 const p=c.params,N=72,raw=Array(N).fill(0),bin=a=>Math.floor(((a%TAU+TAU)%TAU)/TAU*N)%N,local=cells.filter(q=>dist(s,q)<=p.range);
 for(const q of local){const d=dist(s,q),bearing=Math.atan2(q.y-s.y,q.x-s.x),m=q.certainty**2*Math.max(0,1-d*d/(p.range*p.range))*p.resolution**2;
  const span=Math.asin(clamp((p.radius+p.resolution*Math.SQRT1_2)/Math.max(d,1e-9),0,1));for(let k=0;k<N;k++)if(Math.abs(angle((k+.5)*TAU/N-bearing))<=span+TAU/N/2)raw[k]+=m;
 }
 const values=raw.map((_,i)=>[-2,-1,0,1,2].reduce((v,j)=>v+raw[(i+j+N)%N]*(3-Math.abs(j)),0)/9),blocked=values.map(v=>v>p.threshold),desired=Math.atan2(target.y-s.y,target.x-s.x),candidates=[];
 // Candidate directions are free valley sectors; target-nearest + continuity costs choose one.
 for(let k=0;k<N;k++)if(!blocked[k]){const a=(k+.5)*TAU/N;candidates.push({angle:a,index:k,cost:p.goalWeight*Math.abs(angle(a-desired))+.22*Math.abs(angle(a-previous))});}
 candidates.sort((a,b)=>a.cost-b.cost);const selected=candidates[0]?.angle;
 return{...(selected===undefined?reach(s,0,0,p):steer(s,selected,p,p.maxSpeed*(1-.6*clamp(values[bin(selected)]/p.threshold,0,1)))),kind:'histogram',values,blocked,candidates,selected,cells:local};
}
function trajectory(s,v,w,p,world){
 let q={...s},min=world.clearance(s),safe=true,reason='',path=[{x:s.x,y:s.y}];const advance=(vv,ww)=>{const next=integrate(q,vv,ww,p.dt),margin=Math.abs(vv*ww)*p.dt*p.dt/8+1e-7;
  const clearance=world.segmentClearance(q,next,margin);world.checks++;min=Math.min(min,clearance);if(clearance<=0){safe=false;return false;}q=next;path.push({x:q.x,y:q.y});return true;};
 for(let t=0;t<p.horizon-1e-9;t+=p.dt)if(!advance(v,w)){reason='collision';break;}
 const horizonEnd={...q};if(safe){let bv=v,bw=w;for(let k=0;k<100&&(bv>1e-8||Math.abs(bw)>1e-8);k++){if(!advance(bv,bw)){reason='braking';break;}bv=Math.max(0,bv-p.accel*p.dt);bw=Math.sign(bw)*Math.max(0,Math.abs(bw)-p.angularAccel*p.dt);}}
 return{safe,reason,path,min,end:horizonEnd};
}
export function dynamicWindow(s,target,c,world){
 const p=c.params,window={vmin:Math.max(0,s.v-p.accel*p.dt),vmax:Math.min(p.maxSpeed,s.v+p.accel*p.dt),wmin:Math.max(-p.maxOmega,s.w-p.angularAccel*p.dt),wmax:Math.min(p.maxOmega,s.w+p.angularAccel*p.dt)},candidates=[];
 let chosen=null,best=-Infinity;
 const vs=Array.from({length:7},(_,i)=>window.vmin+(window.vmax-window.vmin)*i/6),ws=Array.from({length:15},(_,i)=>window.wmin+(window.wmax-window.wmin)*i/14);if(window.wmin<=0&&window.wmax>=0)ws.push(0);
 for(const v of vs)for(const w of ws){const t=trajectory(s,v,w,p,world),heading=Math.cos(angle(Math.atan2(target.y-t.end.y,target.x-t.end.x)-t.end.theta)),progress=dist(s,target)-dist(t.end,target);
  const score=p.goalWeight*(heading+progress*2)+p.clearanceWeight*Math.min(t.min,2)/2+p.speedWeight*v/p.maxSpeed;
  const candidate={v,w,score,safe:t.safe,reason:t.reason,path:t.path,clearance:t.min};candidates.push(candidate);if(t.safe&&score>best){best=score;chosen=candidate;}}
 return{v:chosen?.v??0,w:chosen?.w??0,kind:'window',window,candidates,chosen,emergency:!chosen};
}
export function pathLength(path){return path.reduce((v,q,i)=>v+(i?dist(path[i-1],q):0),0);}
export function* experiment(raw){
 const c=normalizeConfig(raw),p=c.params,w=new World(c.map,p.radius),metrics={expanded:0,samples:0,rewires:0,planningComputeMs:0,controlComputeMs:0,collisionChecks:0,pathLength:0,executionLength:0,simulationTime:0,minClearance:null,arrived:false,collided:false,safetyStops:0,steps:0},base={version:VERSION,config:c,metrics,phase:'initial',path:[],trail:[],robot:{...c.map.start,theta:Math.atan2(c.map.goal.y-c.map.start.y,c.map.goal.x-c.map.start.x),v:0,w:0},status:'ready',reason:''};
 const finish=(status,reason)=>{base.status=status;base.reason=reason;base.phase='done';metrics.collisionChecks=w.checks;return base;};
 if(!w.free(c.map.start)||!w.free(c.map.goal))return finish('invalid','起点或终点与机器人尺寸冲突');
 if(dist(c.map.start,c.map.goal)<.15){metrics.arrived=true;return finish('arrived','起终点重合');}
 let robot=base.robot;metrics.minClearance=w.clearance(robot);base.trail=[{x:robot.x,y:robot.y}];
 if(c.mode!=='local'){
  const planner=['astar','dijkstra'].includes(c.algorithm)?searchGrid(w,c):searchTree(w,c);base.phase='planning';
  while(true){const t=performance.now(),next=planner.next();metrics.planningComputeMs+=performance.now()-t;metrics.collisionChecks=w.checks;
   if(next.done){const r=next.value;metrics.expanded=r.expanded??metrics.expanded;metrics.samples=r.samples??metrics.samples;metrics.rewires=r.rewires??metrics.rewires;base.path=r.path;metrics.pathLength=pathLength(r.path);if(r.nodes)base.trace={kind:'tree',nodes:r.nodes,history:r.history||[],path:r.path};if(r.status!=='found')return finish(r.status,r.reason);if(c.mode==='path'){metrics.minClearance=Math.min(...r.path.slice(1).map((q,i)=>w.segmentClearance(r.path[i],q)));return finish('found',r.reason);}break;}
   base.trace=next.value;metrics.expanded=next.value.expanded??0;metrics.samples=next.value.iteration??0;metrics.rewires=next.value.rewires??0;if(next.value.path)base.path=next.value.path;yield base;
  }
 }
 base.phase='execution';base.status='running';const cells=grid(c.map,p.resolution),history=[];let previous=robot.theta,waypoint=1;
 for(let i=0;i<p.maxSteps;i++){
  let target=c.map.goal;if(c.mode==='navigation'){
   while(waypoint<base.path.length-1&&dist(robot,base.path[waypoint])<.14)waypoint++;
   target=base.path[waypoint];
  }
  const start=performance.now(),method=c.mode==='local'?c.algorithm:c.local;let control;
  if(method==='vff'||method==='apf')control=forceField(robot,target,c,cells,method==='apf');
  else if(method==='vfh'){control=histogram(robot,target,c,cells,previous);if(control.selected!==undefined)previous=control.selected;}
  else if(method==='dwa')control=dynamicWindow(robot,target,c,w);
  else control={...steer(robot,Math.atan2(target.y-robot.y,target.x-robot.x),p,Math.min(p.maxSpeed,dist(robot,target)*2)),kind:'tracker',target};
  const next=integrate(robot,control.v,control.w,p.dt),margin=Math.abs(control.v*control.w)*p.dt*p.dt/8+1e-7;
  // A shared exact swept-disc guard prevents executing a predicted collision. It is not a planner.
  if(!w.edge(robot,next,margin)||control.emergency){metrics.safetyStops++;control.v=0;control.w=0;next.x=robot.x;next.y=robot.y;next.theta=robot.theta;control.safetyStop=true;}
  const sweptClearance=w.segmentClearance(robot,next,control.safetyStop?0:margin);
  metrics.controlComputeMs+=performance.now()-start;metrics.executionLength+=dist(robot,next);robot={...next,v:control.v,w:control.w};base.robot=robot;metrics.simulationTime=(i+1)*p.dt;metrics.steps=i+1;
  metrics.minClearance=Math.min(metrics.minClearance,sweptClearance,w.clearance(robot));metrics.collisionChecks=w.checks;base.trail.push({x:robot.x,y:robot.y});base.trace=control;history.push({...robot});if(history.length>100)history.shift();
  if(w.clearance(robot)<=0){metrics.collided=true;return finish('collision','执行轨迹发生碰撞');}
  if(dist(robot,c.map.goal)<.22){metrics.arrived=true;return finish('arrived','到达目标');}
  if(history.length===100&&Math.max(...history.map(q=>dist(q,robot)))<.3)return finish('stuck',metrics.safetyStops?'安全停车后无进展；局部方法未找到可执行方向':'局部停滞或振荡；不是全局不可达证明');
  yield base;
 }
 return finish('timeout','仿真步数预算耗尽，尚未到达目标');
}
export function execute(config){const it=experiment(config);while(true){const n=it.next();if(n.done)return copy(n.value);}}
