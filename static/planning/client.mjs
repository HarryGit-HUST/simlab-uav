/** One authoritative physics/algorithm session; shared by UI and real-physics batch runs. */
export class SessionClient {
  constructor({onModel=()=>{},onFrame=()=>{},onConnection=()=>{},onError=()=>{},analysis='full'}={}){Object.assign(this,{onModel,onFrame,onConnection,onError,analysis});this.pending=new Map();this.epoch=1;this.frame=null;this.state=null;this.info=null;this.disposed=false;this.generation=0;this.retry=0;}
  async api(path,options={}){const headers=new Headers(options.headers);if(this.info?.token)headers.set('Authorization','Bearer '+this.info.token);const r=await fetch(path,{...options,headers});const value=await r.json();if(!r.ok){const e=Error(typeof value.detail==='string'?value.detail:'仿真接口失败');e.status=r.status;throw e;}return value;}
  async create(config,kind='student'){const a=await this.api('/api/navigation/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,config})});this.info=a;try{await this.connect(a);return a;}catch(e){await this.close().catch(()=>{});throw e;}}
  async connect(info){this.info=info;this.disposed=false;const generation=++this.generation;this.model=await this.api('/api/sessions/'+info.session_id+'/model');if(this.model.simulation!=='navigation')throw Error('此会话不是避障实验');this.onModel(this.model);this.onConnection(false);this.frame=null;this.state=null;this.epoch=1;
    return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{this.ready=null;reject(Error('等待仿真状态超时'));},12000);this.readyReject=reject;this.ready=()=>{clearTimeout(timeout);this.readyReject=null;resolve(this);};const protocol=location.protocol==='https:'?'wss:':'ws:';const ws=new WebSocket(protocol+'//'+location.host+'/ws/sessions/'+info.session_id);this.socket=ws;
      ws.onopen=()=>ws.send(JSON.stringify({v:1,type:'auth',token:info.token,analysis:this.analysis}));
      ws.onmessage=e=>{if(generation!==this.generation)return;try{this.receive(JSON.parse(e.data));}catch(e){this.onError(e);}};
      ws.onerror=()=>{};
      ws.onclose=()=>{if(generation!==this.generation)return;clearTimeout(timeout);this.online=false;this.onConnection(false);for(const p of this.pending.values()){clearTimeout(p.timeout);p.reject(Error('连接中断，实验已暂停'));}this.pending.clear();if(this.ready){this.ready=null;reject(Error('连接中断，请重新连接'));}if(!this.disposed&&this.retry++<5)this.reconnectTimer=setTimeout(()=>this.connect(info).catch(e=>this.onError(e)),Math.min(3000,600*this.retry));};
    });
  }
  receive(m){if(m.type==='ping'){this.socket.send(JSON.stringify({v:1,type:'pong',nonce:m.nonce}));return;}
    if(m.type==='hello'){this.info.role=m.role;return;}
    if(m.type==='error'||m.type==='fatal'){const p=this.pending.get(m.request_id);if(p){clearTimeout(p.timeout);this.pending.delete(m.request_id);p.reject(Error(m.message));}else this.onError(Error(m.message));return;}
    if(m.type==='ack'&&m.status==='applied'){const p=this.pending.get(m.request_id);if(p){p.ack=m;this.settle();}return;}
    if(m.type==='state'&&m.model_hash===this.model.model_hash){if(m.epoch<this.epoch)return;if(m.epoch>this.epoch){this.frame=null;this.state=null;this.epoch=m.epoch;}if(this.state&&m.seq<=this.state.seq)return;this.state=m;this.epoch=m.epoch;this.lastStateAt=performance.now();if(this.frame&&this.frame.tick_id===m.tick_id){const changed=this.frame.physics?.settings?.paused!==m.settings.paused;this.frame.physics=m;this.frame.robot=m.robot;if(changed)this.emitFrame();}this.settle();}
    if(m.type==='analysis'){if(m.epoch<this.epoch)return;if(m.epoch>this.epoch){this.frame=null;this.state=null;this.epoch=m.epoch;}if(this.frame&&m.tick_id<this.frame.tick_id)return;this.frame=m.frame;this.frame.session_id=m.session_id;this.frame.epoch=m.epoch;this.lastStateAt=performance.now();if(this.state?.tick_id===m.tick_id&&this.state.epoch===m.epoch)this.frame.physics=this.state;this.frame.robot=this.frame.physics.robot;this.emitFrame();this.settle();}
  }
  emitFrame(){this.retry=0;if(!this.online){this.online=true;this.onConnection(true);}this.onFrame(this.frame);if(this.ready){const ready=this.ready;this.ready=null;ready();}}
  settle(){for(const[id,p]of this.pending){const a=p.ack;if(a&&this.state?.epoch===a.epoch&&this.state.seq>=a.state_seq&&(a.analysis_tick===undefined||this.frame?.epoch===a.epoch&&this.frame.tick_id>=a.analysis_tick)){clearTimeout(p.timeout);this.pending.delete(id);p.resolve(this.frame);}}}
  command(type,payload={}){if(this.info?.role!=='control'||this.socket?.readyState!==1)return Promise.reject(Error('当前为只读观看或连接尚未就绪'));const request_id=crypto.randomUUID();return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{this.pending.delete(request_id);reject(Error('仿真指令超时，已暂停'));},15000);this.pending.set(request_id,{resolve,reject,timeout});this.socket.send(JSON.stringify({v:1,type,request_id,session_id:this.info.session_id,epoch:this.epoch,payload}));});}
  async tick(count=1){return this.command('nav.tick',{count});}
  async batchTick(count=20){const wait=45-(performance.now()-(this.lastBatchAt||0));if(wait>0)await new Promise(r=>setTimeout(r,wait));this.lastBatchAt=performance.now();return this.command('nav.batch_tick',{count});}
  async resume(){if(this.frame?.phase==='planned')await this.command('nav.execute');return this.command('sim.resume');}
  async pause(){if(this.info?.role==='control'&&this.socket?.readyState===1)return this.command('sim.pause');}
  async reset(){return this.command('sim.reset');}
  disconnect(){if(this.readyReject){this.readyReject(Error('实验连接已关闭'));this.readyReject=null;this.ready=null;}this.disposed=true;this.generation++;clearTimeout(this.reconnectTimer);this.socket?.close();this.online=false;this.onConnection(false);for(const p of this.pending.values()){clearTimeout(p.timeout);p.reject(Error('实验连接已关闭'));}this.pending.clear();}
  async close({remove=true}={}){if(remove&&this.info?.role==='control'){const r=await fetch('/api/sessions/'+this.info.session_id,{method:'DELETE',headers:{Authorization:'Bearer '+this.info.token}});if(!r.ok&&r.status!==404)throw Error('实验回收未确认，请重试');}this.disconnect();this.info=null;}
  export(){if(!this.frame)return null;const {session_id,...frame}=this.frame;return {...frame,engine:this.model.engine,model_hash:this.model.model_hash,runtime:this.model.runtime,metricsScope:'MuJoCo: 200 Hz sampled clearance/contact; separate from the geometric teaching model'};}
}
export async function runPhysicsBatch(configs,{onResult=()=>{},signal}={}){
  let active=null;const abort=()=>active?.close().catch(()=>{});signal?.addEventListener('abort',abort);
  try{for(let i=0;i<configs.length;i++){
    if(signal?.aborted)break;active=new SessionClient({analysis:'summary'});let record;
    try{await active.create(configs[i]);let f=active.frame,guard=0;while(!['done','planned'].includes(f.phase)){if(signal?.aborted)break;f=await active.batchTick(20);if(++guard>15000)throw Error('控制协议预算异常');}if(signal?.aborted)break;record=active.export();record.engine='mujoco';record.completed=true;}
    catch(e){if(signal?.aborted)break;record={engine:'mujoco',config:configs[i],status:'error',reason:e.message,metrics:{},failure_scope:'infrastructure'};}
    finally{if(active?.info)await active.close();active=null;}
    await onResult(record,i,configs.length);
  }}finally{signal?.removeEventListener('abort',abort);if(active?.info)await active.close();}
}
