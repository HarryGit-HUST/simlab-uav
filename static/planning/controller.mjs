/** Persistent algorithm state for one physics session. No DOM, network or synthetic motion. */
import {normalizeConfig,World,PLANNERS,searchGrid,searchTree,grid,forceField,histogram,dynamicWindow,steer,integrate,dist,pathLength,copy,VERSION} from './core.mjs';
export const CONTROLLER_VERSION='simlab-navigation-2';
export class NavigationController {
  constructor(config){this.config=normalizeConfig(config);this.world=new World(this.config.map,this.config.params.radius);this.cells=grid(this.config.map,this.config.params.resolution);this.path=[];this.trace=null;this.trail=[];this.recent=[];this.waypoint=1;this.previous=0;this.phase=PLANNERS.includes(this.config.algorithm)?'planning':'execution';this.status='ready';this.reason='';this.metrics={expanded:0,samples:0,rewires:0,planningComputeMs:0,controlComputeMs:0,physicsComputeMs:0,collisionChecks:0,pathLength:0,geometricClearance:null,executionLength:0,simulationTime:0,minClearance:null,arrived:false,collided:false,safetyStops:0,steps:0};if(this.phase==='planning')this.planner=['astar','dijkstra'].includes(this.config.algorithm)?searchGrid(this.world,this.config):searchTree(this.world,this.config);}
  get terminal(){return this.phase==='done'||this.phase==='planned';}
  finish(status,reason){this.phase='done';this.status=status;this.reason=reason;}
  advance(robot,count=1){
    if(this.terminal)return null;
    if(this.phase==='planning'){
      const started=performance.now();
      for(let i=0;i<count;i++){
        const n=this.planner.next();
        if(n.done){const r=n.value;this.path=r.path;this.metrics.pathLength=pathLength(this.path);if(this.path.length>1)this.metrics.geometricClearance=Math.min(...this.path.slice(1).map((q,i)=>this.world.segmentClearance(this.path[i],q)));for(const k of ['expanded','samples','rewires'])this.metrics[k]=r[k]??this.metrics[k];if(r.nodes)this.trace={kind:'tree',nodes:r.nodes,history:r.history||[],path:r.path};if(r.status!=='found')this.finish(r.status,r.reason);else if(this.config.mode==='path'){this.phase='planned';this.status='found';this.reason='路径已找到，尚未执行';}else{this.phase='execution';this.status='ready';this.reason='规划完成，开始跟踪';}break;}
        this.trace=n.value;this.status='running';this.metrics.expanded=n.value.expanded??0;this.metrics.samples=n.value.iteration??0;this.metrics.rewires=n.value.rewires??0;if(n.value.path)this.path=n.value.path;
      }
      this.metrics.planningComputeMs+=performance.now()-started;this.metrics.collisionChecks=this.world.checks;return null;
    }
    const started=performance.now(),p=this.config.params;let target=this.config.map.goal;
    if(this.path.length){while(this.waypoint<this.path.length-1&&dist(robot,this.path[this.waypoint])<.14)this.waypoint++;target=this.path[this.waypoint];}
    const method=this.config.mode==='local'?this.config.algorithm:this.config.local;let c;
    if(method==='vff'||method==='apf')c=forceField(robot,target,this.config,this.cells,method==='apf');
    else if(method==='vfh'){c=histogram(robot,target,this.config,this.cells,this.previous);if(c.selected!==undefined)this.previous=c.selected;}
    else if(method==='dwa')c=dynamicWindow(robot,target,this.config,this.world);
    else c={...steer(robot,Math.atan2(target.y-robot.y,target.x-robot.x),p,Math.min(p.maxSpeed,dist(robot,target)*2)),kind:'tracker',target};
    const predicted=integrate(robot,c.v,c.w,p.dt);if(!this.world.edge(robot,predicted,Math.abs(c.v*c.w)*p.dt*p.dt/8+1e-7)||c.emergency){c.v=0;c.w=0;c.safetyStop=true;this.metrics.safetyStops++;}
    this.trace={...c,input:copy(robot)};this.metrics.controlComputeMs+=performance.now()-started;this.metrics.collisionChecks=this.world.checks;this.status='running';this.reason='';return {v:c.v,w:c.w};
  }
  executePath(){if(this.phase!=='planned')throw Error('没有待执行的路径');this.phase='execution';this.status='ready';this.reason='';}
  observe(o){
    this.robot=o.robot;Object.assign(this.metrics,{simulationTime:o.sim_time,executionLength:o.execution_length??this.metrics.executionLength,minClearance:o.min_clearance??this.world.clearance(o.robot),physicsComputeMs:o.physics_compute_ms??0,collided:!!o.collision});
    if(!this.trail.length||o.sim_time>this.trail.at(-1).t){this.trail.push({...o.robot,t:o.sim_time});if(o.sim_time>0){this.recent.push(copy(o.robot));this.metrics.steps++;if(this.recent.length>100)this.recent.shift();}}
    if(o.collision)this.finish('collision','MuJoCo 检测到实际接触');
    else if(dist(o.robot,this.config.map.goal)<.22){this.metrics.arrived=true;this.finish('arrived','已到达目标');}
    else if(this.phase==='execution'&&this.metrics.steps>=this.config.params.maxSteps)this.finish('timeout','执行步数预算耗尽');
    else if(this.phase==='execution'&&this.recent.length===100&&Math.max(...this.recent.map(q=>dist(q,o.robot)))<.3)this.finish('stuck','实际运动停滞或局部振荡');
  }
  snapshot(){return {version:VERSION,controllerVersion:CONTROLLER_VERSION,config:this.config,phase:this.phase,status:this.status,reason:this.reason,trace:this.trace,path:this.path,trail:this.trail,robot:this.robot,metrics:this.metrics};}
}
