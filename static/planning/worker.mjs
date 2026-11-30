import {experiment,normalizeConfig,execute,VERSION,copy} from './core.mjs';
let iterator,config,current;
self.onmessage=async({data:d})=>{try{
 if(d.action==='init'){config=normalizeConfig(d.config);iterator=experiment(config);current={config,version:VERSION,phase:'initial',status:'ready',reason:'',path:[],trail:[],robot:{...config.map.start,theta:Math.atan2(config.map.goal.y-config.map.start.y,config.map.goal.x-config.map.start.x),v:0,w:0},metrics:{}};postMessage({state:current,done:false});}
 if(d.action==='advance'){if(!iterator)throw Error('请先复位');let done=false;for(let i=0;i<Math.min(50,Math.max(1,d.count||1));i++){const n=iterator.next();current=n.value;done=n.done;if(done)break;}postMessage({state:current,done});}
 if(d.action==='batch'){const inputs=d.configs;if(!Array.isArray(inputs)||inputs.length>80)throw Error('单批最多 80 次实验');for(let i=0;i<inputs.length;i++){const state=execute(inputs[i]);postMessage({batch:true,index:i,total:inputs.length,result:{version:VERSION,config:state.config,status:state.status,reason:state.reason,metrics:state.metrics,path:state.path}});await new Promise(r=>setTimeout(r,0));}postMessage({batchDone:true});}
 }catch(e){postMessage({error:String(e.message||e)});}};
