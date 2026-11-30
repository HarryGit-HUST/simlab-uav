import {rng,copy} from './core.mjs';
export const SCENES={
 open:{name:'开阔与稀疏障碍',start:{x:2,y:7},goal:{x:18,y:7},obstacles:[{x:7,y:9,w:1.3,h:1.4},{x:11,y:3,w:1.2,h:1.6},{x:14,y:8.8,w:1.1,h:1.8}]},
 trap:{name:'U 形局部陷阱',start:{x:4,y:7},goal:{x:17,y:7},obstacles:[{x:10,y:3,w:.6,h:8},{x:5,y:3,w:5,h:.6},{x:5,y:10.4,w:5,h:.6}]},
 narrow:{name:'窄通道',start:{x:2,y:7},goal:{x:18,y:7},obstacles:[{x:8,y:0,w:2,h:6.5},{x:8,y:7.5,w:2,h:6.5}]},
 detour:{name:'大型遮挡与绕行',start:{x:2,y:7},goal:{x:18,y:7},obstacles:[{x:8,y:3,w:3,h:8}]},
 random:{name:'随机障碍',start:{x:1.5,y:1.5},goal:{x:18.5,y:12.5},obstacles:[]},
 unreachable:{name:'不可达目标',start:{x:2,y:7},goal:{x:17,y:7},obstacles:[{x:14,y:4,w:5,h:.7},{x:14,y:9.3,w:5,h:.7},{x:14,y:4,w:.7,h:6},{x:18.3,y:4,w:.7,h:6}]},
};
export function scene(id='open',seed=42){const m={width:20,height:14,...copy(SCENES[id]||SCENES.open),id};if(id==='random'){const r=rng(seed);for(let i=0;i<22;i++){const o={x:3+r()*13.8,y:.8+r()*11,w:.5+r()*1.1,h:.5+r()*1.1};m.obstacles.push(o);}}return m;}
